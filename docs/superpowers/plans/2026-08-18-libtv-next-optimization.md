# LibTV 下一步对标优化计划

原则：一次只完成一个可验收闭环，不把整套 LibTV 功能同时铺开。

1. **节点统一（已完成）**：统一文本、图片、视频、脚本节点的标题栏、内容区、输入区、端口和缩放规则。
2. **数据连线**：让每条连线真正传递上游数据，并明确 fresh / stale / missing 状态。
3. **主生产链**：打通“文本 → 脚本 → 分镜 → 图片 → 视频”，每一步都可单独修改和重跑。
4. **素材与模型**：补齐素材库、模型目录、节点级模型选择和供应商配置。
5. **时间线与导出**：加入镜头排序、时长、字幕、配音、音乐、合成与可检查导出。
6. **Agent 协作**：Agent 只编排同一张画布上的节点和任务，补齐确认、重试、失败恢复和结果回写。

第 2 步“数据连线”进度：

- [x] 连线外观与动画统一（流星连线、数据类型配色、stale / missing 覆盖色）。
- [x] 文本连线真实传递：`resolveCanvasPromptTransfer()` 按 revision 比对得出 fresh / stale，上游删除报 missing。
- [x] 媒体连线接入同一契约：`resolveCanvasMediaTransfer()` 让图片 / 视频引用也带 revision 状态，无法解析的上游进入 `missingSourceNodeIds` 而不是被静默丢弃。
- [x] 视频节点引用路径（`getVideoNodeReferenceImages()`）接入同一契约，并修掉跨类型共用循环下标导致的编号错误（`[视频, 图片]` 会显示成“上游图片 2”）。
- [x] 区分 pending 与 missing：上游被删 → `missing` → 红色提示并阻断生成；上游还在但尚无媒体 → `pendingSourceNodeIds` → 琥珀色提示「N 个上游节点尚未生成，将不带这些引用生成」，**不阻断**。决策理由：工作流预设先建节点再连线、最后才生成，把 pending 当作 missing 会直接锁死主创作流程。两者同时成立时 missing 优先。
- [ ] 真机验收：改上游图片 → 下游变 stale；删上游图片 → 下游变 missing 且阻断生成。

第 3 步“主生产链”进度：

- [x] 脚本 → 分镜（`onSplit` → `createStoryboardShotsFromText()`）。
- [x] 分镜 → 图片（`展开到画布` → `expandScriptNodeToImageNodes()`）。
- [x] 图片 → 视频（`生成分镜视频` → `expandStoryboardImagesToVideoNodes()`）：链路最后一环打通。纯规则在 `storyboard-video-plan.ts`，含镜头时长 1-60s 到视频 4-15s 的钳制与调整计数、未出图分镜的跳过统计、手改 prompt 在重跑时的保留。
- [x] 文本 → 脚本（`从上游取用` → `resolveScriptSourcePull()`）：采用显式取用而非自动灌入，与整条链路「手改优先、显式重跑」的规则一致。取用是替换不是合并（合并会得到两边都不符的中间态，且误操作可撤销），上游为空时绝不覆盖已手写内容，取用后不自动拆分。
- [ ] 每一步「可单独修改和重跑」的完整验收：改中间任一环 → 下游变 stale → 单独重跑该环。
- [ ] 真机验收整条链路。

## 可维护性：把编排逻辑抽出 ai-canvas.tsx

背景：`ai-canvas.tsx` 8400+ 行、无测试文件，约占全库源码 10%。同一类「按存活项下标编号」的缺陷已在该文件里出现两次（`ce26736` 跨类型共用循环下标、`0df5688` 跳过分镜后重新编号），两次都靠人眼读代码发现——纯模块测试全绿也拦不住，因为缺陷在胶水层。

做法：不做大重构。每次把一个编排函数改成「读快照 → 返回操作列表」的纯函数，`ai-canvas.tsx` 只保留「把操作应用到 editor」。

- [x] `expandStoryboardImagesToVideoNodes` → `storyboard-video-plan.ts`
- [x] `expandScriptNodeToImageNodes` → `storyboard-image-plan.ts`
- [x] 共享规则收敛到 `storyboard-expansion-rules.ts`：手改优先（`resolveExpansionPrompt`）与按镜头编号（`storyboardNodeLabel`）各只保留一处定义
- [x] `createTextToVideoWorkflow` / `createImageToPromptWorkflow` → `workflow-presets.ts` 增加 `getWorkflowPresetSpec()` 与 `resolveWorkflowPresetLink()`；两个函数合并为一个由 spec 驱动的 `createWorkflowPreset()`。连线方向是这里最容易写反的决策——两个预设方向相反（text-to-video 是文本→视频，image-to-prompt 是图片→文本），接反会让文本节点给自己喂空提示词，现在由测试锁住。
- [x] 生成前置判断 → `generation-readiness.ts` 增加 `resolveGenerationGate()`。原先「能不能生成」有 4 处独立实现（生成面板 `canSubmit`、`fillHolder` 的节点态与传输态两处、视频路径一处），「上游引用缺失」这句话在 7 处写死。其中视频路径的 `isResumableTask` 绕过规则（服务商已受理的任务即使上游断了也要允许恢复，否则结果被弃置）此前完全没有测试，现已固化。
- [ ] 更远：生成结果写回、批注、切图、持久化各自的编排层

注意：抽离**不以减少 `ai-canvas.tsx` 行数为目标**（8447 → 8466 → 8472，构造快照与 spec 分支都要代码）。目标是让决策逻辑可测；留在文件里的应当只剩难以写错的 editor 调用。

## P1：真实模型接入体验

来自 `docs/LHY_CAPABILITY_AND_OPTIMIZATION_REPORT.md` 第 5 节，优先级高于第 4 步「素材与模型」。

- [x] 保存前配置校验（`api-config-validation.ts`）：原先只检查「非空 Base URL 是否以 http 开头」，空 Base URL 因短路反而放行，配错要等到生成才发现。现在一次报出全部问题；空 API Key 只警告不阻断（密钥可能来自环境变量或服务端已存，硬拦会让「只改模型」无法保存）。
- [x] 错误分类（`generation-failure.ts`）：`GenerationRequestError` 让 HTTP 状态穿过 throw（此前在抛出处被丢弃，是 401/404/429/502 全都长一样的根因）；分类给出原因、下一步和 `retryable`，避免引导不可能成功的重试。
- [ ] 模型能力检测：不要把普通文生图模型当作局部编辑模型使用。需要先定「能力」从哪来——模型目录里的人工确认分类，还是按模型名推断，还是探测一次。
- [ ] 可取消重试：长任务需要能中止；视频任务已有 `taskId` 可恢复，图片没有。
- [ ] 费用预估与速率限制提示：需要各服务商计价数据，建议只做「本次请求规模」提示而非精确金额。

## 当前唯一硬缺口：真机验收

上述第 2、3 步的逻辑全部由单元测试覆盖，但胶水层与 UI 时机从未在浏览器中实际走过。已知该开发机上 CDP 截图会超时（Windows 150% 缩放 + tldraw 合成层），因此需要人工点击验收：

1. 整条链路：文本 → `从上游取用` → `拆成分镜` → `展开到画布` → `生成分镜视频`
2. 改上游图片 → 下游变 stale；删上游图片 → 下游变 missing 且生成按钮禁用
3. 连接尚未出图的图片节点 → 琥珀色 pending 提示，且生成按钮**仍可点**
4. API 配置中清空 Base URL 保存 → 出现问题列表而非「保存成功」
