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
