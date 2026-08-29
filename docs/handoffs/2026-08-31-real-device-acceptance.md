# 2026-08-31 真机验收清单

把七份计划里剩下的 13 项验收合并成一次可连续执行的走查。代码侧已全部完成（1341 用例通过、tsc 干净、eslint 0 problem、build 成功），**唯一缺的就是真实产品行为**。

按顺序做，不要跳。每项只在有真实浏览器行为或命令输出证据时才勾选；失败项保留未勾选并在末尾「真实缺口」里写清现象。

---

## 0. 开工前必读：数据不在 Git 里

`git clone` 只带来代码。以下内容全部在仓库之外，克隆到另一台机器后**不会跟过去**：

| 内容 | 位置 | 大小 |
|---|---|---|
| 画布内容、项目 | `%LOCALAPPDATA%\LHY Canvas\projects` | 14 MB |
| 当前状态、素材 | `%LOCALAPPDATA%\LHY Canvas\data` | 17 MB |
| 备份 | `%LOCALAPPDATA%\LHY Canvas\backups` | 25 MB |
| API 连接（已加密） | `%LOCALAPPDATA%\LHY Canvas\data\provider-connections.v1.enc.json` | — |
| 加密主密钥 | 同目录 `provider-vault-key.dpapi` | — |

**主密钥用 Windows DPAPI `CurrentUser` 作用域包装**（`provider-vault.ts:59`），绑定当前 Windows 账户 + 本机。
拷贝这两个文件到别的机器或别的账户**解不开**，这是设计如此，不是 bug。

因此在**另一台机器**上验收前必须先做：

- [ ] 在 API 配置面板重新录入两条连接的 Key：
  - 文字连接 `gemini-3.7-flash`，`https://generativelanguage.googleapis.com/v1beta/openai`（openai-compatible）
  - 图片连接 `gemini-3.1-flash-image`，`https://aiplatform.googleapis.com`（vertex-express）
- [ ] 如果要带上现有画布，手动复制整个 `%LOCALAPPDATA%\LHY Canvas\` 目录（约 56 MB），**但跳过 `provider-vault-key.dpapi` 和 `provider-connections.v1.enc.json`**（拷过去无用，且不该到处放）。

> 在**本机**验收则无需任何准备，两条连接的 Key 已在库里（`configured: true`）。

---

## 1. 启动与冒烟

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Start-LHYCanvas.ps1 -NoBrowser`
- [ ] `/` 返回 200；`/api/projects` 返回 200 且含 `"id":"legacy"`；`/api/provider-connections` 返回 200 且两条连接 `configured: true`
  - 注：`GET /api/models` 返回 405 是正确的，该路由只接受 POST

> 本机已于 2026-08-29 验证通过，换机后需重跑。

## 2. 项目与旧数据（`project-home-google-provider`）

- [ ] 首页能创建项目 A 和 B
- [ ] A/B 各写入不同节点 → 刷新 → 来回打开，内容不串
- [ ] legacy「原有画布」可见且内容完整
- [ ] 项目菜单能回到主页
- [ ] 画布菜单里只有画布操作，项目操作只在项目入口（`project-agent-model-workbench` 任务 3）

## 3. Google 三类连接（`provider-connection-workbench`）

- [ ] 新建一条 Google AI Studio 连接和一条自定义图片连接
- [ ] 切换当前连接，确认表单值不串台
- [ ] 三类连接字段互斥；填错时错误提示可操作（能看出该改哪一项）
- [ ] 同一 Base URL 的两条不同连接，模型目录互不污染

## 4. 文字模型健康检测（`text-model-health`）

对文字连接的模型逐个走完四个状态：

- [ ] 未检测 → 显示「未检测」
- [ ] 检测失败 → 显示失败原因，且该模型**不进入** Agent 下拉
- [ ] 检测成功 → 显示「推理可用」，进入下拉
- [ ] 「设为默认」只对成功模型出现，保存后默认模型确实更新

> 注意术语：「分类已确认」只说明用途分类，不代表 API 可用；只有「推理可用」才是真的通了。计划里旧的「连接已验证」文案已被这套逐模型检测取代。

## 5. Vertex 官方模型目录（`vertex-official-model-discovery`）

- [ ] Vertex Express 连接下点「拉取模型」，能实时读到 Google 官方目录
- [ ] 拉到的模型自动进入正确的下拉列表（图片/视频/文字各归各位）

## 6. 文本节点覆盖迭代（`text-node-overwrite-iteration`）

- [ ] 隔离测试画布中完成首次生成
- [ ] 再提一次修改意见 → 结果**覆盖同一节点**，没有新增文本节点
- [ ] 一个可见「文本 Prompt」、一个「当前文本」引用、修改意见输入、发送按钮都可操作
- [ ] 正文编辑后引用摘要同步更新

## 7. 节点拖拽与发送栏（`canvas-node-drag-text-composer`）

- [ ] 拖动节点贴近另一节点，不会带动对方（无隐式 Frame 嵌套）
- [ ] 选中文本节点后发送栏出现；画布平移/缩放、节点移动后发送栏仍跟随

## 8. Agent 节点与项目隔离（`project-agent-model-workbench`）

- [ ] Agent 提示词节点可双击编辑、可缩放，连线不丢
- [ ] 新项目的 Agent 任务列表为空（不泄露其他项目的任务）
- [ ] 回到旧项目，历史任务仍在

## 9. 画布启动自动恢复

- [ ] 全新浏览器打开已有项目 → 自动加载服务端画布，不弹冲突框
- [ ] 浏览器有内容而服务端为空 → 自动发布，不覆盖任何东西
- [ ] 制造 revision 冲突 → **仍然阻塞**并给出两个明确选项

## 10. 375px 窄屏

整轮重跑关键路径：

- [ ] 首页创建/打开可达
- [ ] Agent 侧栏展开时，编辑框和缩放手柄仍可操作
- [ ] 连接工作台的连接条、表单、主操作保持可见
- [ ] 模型下拉单行显示、超长模型名省略而非撑破

---

## 真实缺口

> 走查中每发现一处不符，记在这里：现象、复现路径、影响面。这份列表就是下一轮迭代的输入，优先级高于任何既有计划文档。

（待填写）
