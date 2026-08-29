# 多项目主页、Google 连接与 Agent 文本框实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 在保留旧画布数据的前提下交付真实多项目主页、明确分离的 Google AI Studio/Vertex 连接，以及可缩放和双击编辑的 Agent 提示词节点。

**架构：** `/` 改为项目索引页，`/projects/[projectId]` 按项目记录传入独立 tldraw persistence key。备份和工作区请求携带已验证的项目作用域，媒体内容寻址仓继续共享。Provider 连接用显式 protocol 和 Vertex project 字段构造请求，不再从域名猜测 Key 类型。

**技术栈：** Next.js 16 App Router、React 19、TypeScript、tldraw 5、Zod、Vitest、Testing Library。

---

## 文件职责

- 创建 `src/lib/projects/project.ts`：共享项目类型、ID 和 persistence key 规则。
- 创建 `src/lib/server/project-registry.ts`：项目索引原子读写、legacy 登记和 CRUD。
- 创建 `src/app/api/projects/route.ts`、`src/app/api/projects/[projectId]/route.ts`：项目列表、创建、读取和重命名 API。
- 创建 `src/components/projects/project-home.tsx`：LibTV 风格项目主页。
- 修改 `src/app/page.tsx`、创建 `src/app/projects/[projectId]/page.tsx`：主页与画布路由。
- 创建 `src/components/canvas/canvas-project-context.tsx`：把项目身份传给 tldraw 内部菜单。
- 修改 `src/components/canvas/ai-canvas.tsx`、`canvas-project-header.tsx`、`tldraw-project-menu.tsx`：动态持久化键、回主页菜单、项目名同步。
- 修改 `src/lib/canvas-backup/store.ts` 及 restore 路径模块：项目级当前状态、备份、暂存和日志路径。
- 修改 `src/app/api/canvas-backups/**` 与 `src/lib/canvas/backup-client.ts`：通过 `x-lhy-canvas-project` 传递项目作用域。
- 修改 `src/lib/canvas/workspace.ts`：非 legacy 项目写入 `projects/<id>/...`。
- 修改 `src/lib/canvas/provider-presets.ts`、`src/lib/server/provider-config.ts`、Provider API 与图片路由：三类 Google 连接及错误翻译。
- 创建 `src/components/canvas/agent-prompt-card.tsx` 并修改 `ai-canvas.tsx`、`globals.css`：编辑与缩放。

### 任务 1：项目注册表、主页和动态画布路由

**文件：**
- 创建：`src/lib/projects/project.ts`
- 创建：`src/lib/server/project-registry.ts`
- 创建：`src/lib/server/project-registry.test.ts`
- 创建：`src/app/api/projects/route.ts`
- 创建：`src/app/api/projects/route.test.ts`
- 创建：`src/app/api/projects/[projectId]/route.ts`
- 创建：`src/components/projects/project-home.tsx`
- 创建：`src/components/projects/project-home.test.tsx`
- 修改：`src/app/page.tsx`
- 创建：`src/app/projects/[projectId]/page.tsx`
- 修改：`src/components/canvas/ai-canvas.tsx`
- 创建：`src/components/canvas/canvas-project-context.tsx`
- 修改：`src/components/canvas/canvas-project-header.tsx`
- 修改：`src/components/canvas/tldraw-project-menu.tsx`

- [x] **步骤 1：编写失败测试**

测试必须先断言：空注册表会返回固定 legacy 记录；新项目得到不同的 `asui-ai-image-canvas-v2:<uuid>`；非法 ID 被拒绝；主页显示创建入口和项目卡；画布页把项目 ID 与 persistence key 传给 `AiCanvas`。

```ts
expect(await listProjects(options)).toEqual([
  expect.objectContaining({ id: "legacy", legacy: true, persistenceKey: "asui-ai-image-canvas-v1" }),
])
expect(createProject("项目 A", options).persistenceKey).not.toBe(
  createProject("项目 B", options).persistenceKey,
)
```

- [x] **步骤 2：运行红灯测试**

运行：`pnpm test -- src/lib/server/project-registry.test.ts src/app/api/projects/route.test.ts src/components/projects/project-home.test.tsx`

预期：FAIL，缺少项目注册表、API 或主页组件。

- [x] **步骤 3：实现最小项目模型和 UI**

共享约定：

```ts
export const LEGACY_PROJECT_ID = "legacy"
export function projectPersistenceKey(id: string) {
  return id === LEGACY_PROJECT_ID
    ? "asui-ai-image-canvas-v1"
    : `asui-ai-image-canvas-v2:${id}`
}
```

索引只写 `{id,name,createdAt,updatedAt,persistenceKey,legacy}`，采用临时文件加 rename。`AiCanvas` 改为接收必填 `projectId` 和 `persistenceKey`。项目菜单使用 Next Router 返回 `/`，并将重命名 PATCH 到当前项目。

- [x] **步骤 4：运行绿灯测试**

运行：`pnpm test -- src/lib/server/project-registry.test.ts src/app/api/projects/route.test.ts src/components/projects/project-home.test.tsx src/components/canvas/canvas-toolbar.test.tsx`

预期：上述测试全部 PASS。

### 任务 2：项目级备份与工作区隔离

**文件：**
- 修改：`src/lib/canvas-backup/store.ts`
- 修改：`src/lib/canvas-backup/journal.ts`
- 修改：`src/lib/canvas-backup/restore-lock.ts`
- 修改：`src/lib/canvas-backup/restore-staging.ts`
- 修改：`src/app/api/canvas-backups/_shared.ts`
- 修改：`src/app/api/canvas-backups/route.ts`
- 修改：`src/app/api/canvas-backups/[backupId]/route.ts`
- 修改：`src/app/api/canvas-backups/state/route.ts`
- 修改：`src/app/api/canvas-backups/preview/route.ts`
- 修改：`src/app/api/canvas-backups/restore/route.ts`
- 修改：`src/lib/canvas/backup-client.ts`
- 修改：`src/lib/canvas/workspace.ts`
- 修改：`src/components/canvas/ai-canvas.tsx`
- 测试：`src/lib/canvas-backup/store.test.ts`
- 测试：`src/app/api/canvas-backups/route.test.ts`
- 测试：`src/lib/canvas/backup-client.test.ts`

- [x] **步骤 1：编写失败测试**

验证两个 projectId 的当前状态、备份列表、journal 和 staging 路径不同，而共享 `canvas-assets` 路径不变。验证 legacy 不带 Header 时仍使用旧路径；非法 Header 返回 400。

```ts
expect(currentStateFilePath({ dataRoot, projectId: projectA }))
  .not.toBe(currentStateFilePath({ dataRoot, projectId: projectB }))
expect(canvasBackupAreaPath("asset", { dataRoot, projectId: projectA }))
  .toBe(canvasBackupAreaPath("asset", { dataRoot, projectId: projectB }))
```

- [x] **步骤 2：运行红灯测试**

运行：`pnpm test -- src/lib/canvas-backup/store.test.ts src/app/api/canvas-backups/route.test.ts src/lib/canvas/backup-client.test.ts`

预期：FAIL，当前 API 和路径不认识 `projectId`。

- [x] **步骤 3：实现项目作用域**

为 `CanvasBackupStoreOptions` 增加 `projectId?: string`。新增统一路径函数：legacy 继续旧位置；新项目把 current/backup/journal/staging 放入 `projects/<projectId>`；asset 保持全局。`createCanvasBackupApiClient({ projectId })` 给每个请求附加 `x-lhy-canvas-project`，服务端在 `_shared.ts` 校验并传给全部备份/恢复函数。

工作区写入使用：

```ts
const scope = projectId === "legacy" ? [] : ["projects", projectId]
return writeCanvasWorkspaceFileOutcome(scope, "canvas.tldr", content)
```

- [x] **步骤 4：运行绿灯测试**

运行：`pnpm test -- src/lib/canvas-backup src/app/api/canvas-backups src/lib/canvas/backup-client.test.ts src/lib/canvas/workspace.test.ts`

预期：全部 PASS，旧备份测试保持通过。

### 任务 3：Google 三类连接和请求防混用

**文件：**
- 修改：`src/lib/canvas/api-config.ts`
- 修改：`src/lib/canvas/api-config.test.ts`
- 修改：`src/lib/canvas/provider-presets.ts`
- 修改：`src/lib/canvas/provider-presets.test.ts`
- 修改：`src/lib/server/provider-config.ts`
- 修改：`src/lib/server/provider-config.test.ts`
- 修改：`src/app/api/provider-connections/route.ts`
- 修改：`src/app/api/provider-connections/route.test.ts`
- 修改：`src/app/api/models/route.ts`
- 修改：`src/app/api/models/route.test.ts`
- 修改：`src/app/api/images/generate/route.ts`
- 修改：`src/app/api/images/generate/route.test.ts`
- 修改：`src/lib/server/provider-upstream-error.ts`
- 修改：`src/components/canvas/canvas-toolbar.tsx`
- 修改：`src/components/canvas/canvas-toolbar.test.tsx`

- [x] **步骤 1：编写失败测试**

覆盖三种协议：

```ts
expect(PROVIDER_PROTOCOLS).toContain("vertex-project")
expect(validateBaseUrl("openai-compatible", "https://generativelanguage.googleapis.com"))
  .toBe("https://generativelanguage.googleapis.com/v1beta/openai")
expect(vertexProjectUrl(config)).toBe(
  "https://aiplatform.googleapis.com/v1/projects/neat-gasket-504407-s6/locations/global/publishers/google/models/gemini-2.5-flash-image:generateContent",
)
```

另测：Vertex 项目协议缺少 projectId/location 时保存失败；项目 Key 不会走 Express 路径；Google 结构化 403 映射为 `SERVICE_DISABLED`、权限、Key 限制或结算/配额动作；响应不包含 Key。

- [x] **步骤 2：运行红灯测试**

运行：`pnpm test -- src/lib/canvas/provider-presets.test.ts src/lib/server/provider-config.test.ts src/app/api/provider-connections/route.test.ts src/app/api/models/route.test.ts src/app/api/images/generate/route.test.ts`

预期：FAIL，缺少 `vertex-project` 和项目字段。

- [x] **步骤 3：实现最小协议拆分**

连接元数据新增可选字段：

```ts
type VertexProjectFields = {
  projectId?: string
  location?: string
}
```

Provider 预设改成 `google-ai-studio`、`google-vertex-project`、`google-vertex-express`。AI Studio Base URL 固定规范化为 `/v1beta/openai`，图片默认模型为 `gemini-2.5-flash-image`。Vertex 项目默认 Base URL 为 `https://aiplatform.googleapis.com`、Location 为 `global`，请求使用 `x-goog-api-key` 和完整项目路径。旧 `vertex-express` 记录保持原协议，不静默转换。

- [x] **步骤 4：运行绿灯测试**

运行：`pnpm test -- src/lib/canvas/provider-presets.test.ts src/lib/server/provider-config.test.ts src/app/api/provider-connections/route.test.ts src/app/api/models/route.test.ts src/app/api/images/generate/route.test.ts src/components/canvas/canvas-toolbar.test.tsx`

预期：全部 PASS。

### 任务 4：Agent 提示词节点编辑和缩放

**文件：**
- 创建：`src/components/canvas/agent-prompt-card.tsx`
- 创建：`src/components/canvas/agent-prompt-card.test.tsx`
- 修改：`src/components/canvas/ai-canvas.tsx`
- 修改：`src/app/globals.css`
- 测试：`src/lib/canvas/canvas-layers.test.ts`

- [x] **步骤 1：编写失败测试**

```tsx
await user.dblClick(screen.getByLabelText("Agent 提示词内容"))
expect(screen.getByRole("textbox", { name: "编辑 Agent 提示词" })).toHaveValue(content)
await user.type(textbox, "追加")
await user.keyboard("{Control>}{Enter}{/Control}")
expect(onCommit).toHaveBeenCalledWith(`${content}追加`)
```

另测 Esc 取消、失焦保存、resize handle 回调，以及节点更新仍写 `agentPromptContent`。

- [x] **步骤 2：运行红灯测试**

运行：`pnpm test -- src/components/canvas/agent-prompt-card.test.tsx src/lib/canvas/canvas-layers.test.ts`

预期：FAIL，组件不存在或静态节点没有编辑/缩放行为。

- [x] **步骤 3：实现最小卡片**

`AgentPromptCard` 负责本地 draft 和编辑态；双击进入，`Ctrl+Enter`/blur 调用 `onCommit`，Esc 恢复旧值。`ai-canvas.tsx` 保留 `agent-prompt` 类型和元数据，只更新内容、尺寸和 `updatedAt`。缩放复用 `CanvasNodeResizeHandle` 与 `resizeCanvasNodeSize({kind:"text"})`。

- [x] **步骤 4：运行绿灯测试**

运行：`pnpm test -- src/components/canvas/agent-prompt-card.test.tsx src/components/canvas/text-node-card.test.tsx src/lib/canvas/canvas-layers.test.ts`

预期：全部 PASS。

### 任务 5：集成门禁和真实浏览器验收

**文件：**
- 修改：`docs/superpowers/plans/2026-08-28-project-home-google-provider-agent-prompt.md`（勾选实际完成项）

- [x] **步骤 1：运行静态和完整测试门禁**

运行：

```powershell
pnpm lint
pnpm test
pnpm build
```

预期：三个命令退出码均为 0。

- [ ] **步骤 2：桌面浏览器验收**

启动 `pnpm dev`，验证：首页创建 A/B；两项目写入不同节点后刷新并来回打开不串；legacy 原画布可见；项目菜单回主页；Agent 节点可编辑/缩放且连线不丢；Google 三种连接字段互斥且错误可操作。

- [ ] **步骤 3：窄屏浏览器验收**

以 375px 宽度验证：首页创建/打开可达，Agent 侧栏展开时编辑框和缩放手柄仍可操作。

- [ ] **步骤 4：记录真实结果**

只勾选有命令输出或浏览器行为证据的项目；失败项保留未勾选并记录阻塞，不用构建成功替代 UI 验收。
