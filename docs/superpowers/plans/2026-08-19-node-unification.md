# 画布节点统一实现计划

> **面向 AI 代理的工作者：** 使用 `superpowers:subagent-driven-development` 按任务实现；每个任务先做规格审查，再做代码质量审查。所有步骤使用复选框跟踪。

**目标：** 为文本、图片、视频、脚本节点建立同一套标题栏、状态、事件边界和 resize 外壳，同时保留四类节点各自的业务内容与端口语义。

**架构：** 新增小型、无 tldraw 依赖的 `CanvasNodeHeader` / `CanvasNodeShell` primitives。文本和脚本使用完整 shell；图片和视频继续保留原生 tldraw 媒体 children，只叠加共享 header/status/resize chrome。端口矩阵继续由 `data-graph.ts` 管理，GenerationPanel 继续作为图片/视频节点外部 composer。

**技术栈：** React 19、TypeScript、tldraw 5、Tailwind v4/global design tokens、Vitest、Testing Library。

**工作区约束：** 当前 `lhy-brand` 分支包含上一轮未提交成果；不得创建脱离这些改动的 worktree，不得提交、回退或覆盖无关文件。

---

### 任务 1：共享节点外壳 primitives

**文件：**
- 创建：`src/components/canvas/canvas-node-shell.tsx`
- 创建：`src/components/canvas/canvas-node-shell.test.tsx`
- 修改：`DESIGN.md`

- [x] **步骤 1：编写失败测试**

测试 `CanvasNodeShell` 的四种 `kind`、`CanvasNodeHeader` 的 title/subtitle/status/action slots，以及 Shell 的 header/body/footer 结构。测试 header pointer 可冒泡给画布，带 `data-canvas-node-interactive` 的按钮不会触发外层 pointer handler。

- [x] **步骤 2：运行红灯**

运行：

```powershell
npx vitest run src/components/canvas/canvas-node-shell.test.tsx
```

预期：FAIL，模块或组件尚不存在。

- [x] **步骤 3：实现最小 primitive**

公开类型：

```ts
export type CanvasNodeKind = "text" | "image" | "video" | "script"
export type CanvasNodeStatus = {
  readonly label: string
  readonly tone: "neutral" | "connected" | "stale" | "error"
}
```

`CanvasNodeHeader` 只负责 icon/title/subtitle/status/actions 和 `data-canvas-node-drag-handle`；它不接收 kind，避免和 Shell 产生两个不一致来源。`CanvasNodeShell` 单一拥有 kind，并负责 section/header/body/footer slots 与交互事件隔离。共享导出的 interactive selector 必须同时供 Shell bubble 和 `ai-canvas` capture 使用，覆盖标准表单控件与 `[data-canvas-node-interactive]`，避免 actions/body/footer 的合法控件在 capture 阶段误选节点。禁止读取 editor、shape meta 或 provider 配置。

- [x] **步骤 4：运行绿灯**

运行同一 Vitest 命令，预期全部 PASS。

- [x] **步骤 5：文档化**

在 `DESIGN.md` Node card 中写明共享 primitive、四种 variant、状态 tone 和保留差异。

### 任务 2：文本与脚本接入共享外壳

**文件：**
- 修改：`src/components/canvas/text-node-card.tsx`
- 修改：`src/components/canvas/text-node-card.test.tsx`
- 修改：`src/components/canvas/script-node-card.tsx`
- 修改：`src/components/canvas/script-node-card.test.tsx`
- 修改：`src/app/globals.css`

- [x] **步骤 1：补失败契约测试**

文本节点断言 `data-node-kind="text"`、统一 header 和 starter/writing body/footer 状态；脚本节点断言 `data-node-kind="script"`、统一 header subtitle 与 body/footer。保留现有编辑、拆分、expand、Escape/focus 测试。

- [x] **步骤 2：验证红灯**

```powershell
npx vitest run src/components/canvas/text-node-card.test.tsx src/components/canvas/script-node-card.test.tsx
```

预期：新增统一外壳断言 FAIL，既有行为仍 PASS。

- [x] **步骤 3：接入 primitive**

文本和脚本移除重复 header DOM，改用 `CanvasNodeShell`。文本保留 starter/writing/expanded editor；脚本把 source + shots 包进专属 body，保留镜头编辑与展开行为。不得改变回调签名和 shape meta。

共享外壳接入后同步迁移 CSS：`.canvas-node-shell` 负责 header/body/footer 三行布局，`.canvas-node-header` 负责通用标题栏身份、状态和 actions；文本与脚本只保留各自 variant 的尺寸、色彩和 body 细节。

- [x] **步骤 4：验证绿灯与文件尺寸**

运行聚焦测试；确认新增/修改后的共享组件不超过 200 pure LOC，`text-node-card.tsx` 不再超过 200 pure LOC。

### 任务 3：图片与视频接入共享 header/status chrome

**文件：**
- 创建：`src/components/canvas/canvas-media-node-chrome.tsx`
- 创建：`src/components/canvas/canvas-media-node-chrome.test.tsx`
- 修改：`src/components/canvas/ai-canvas.tsx`
- 修改：`src/app/globals.css`

- [x] **步骤 1：编写失败测试**

测试 image/video 标题、empty/result subtitle、connected/stale status 映射。不得渲染媒体内容，不得复制 image/video asset。

- [x] **步骤 2：验证红灯**

```powershell
npx vitest run src/components/canvas/canvas-media-node-chrome.test.tsx
```

- [x] **步骤 3：实现并接入**

`CanvasMediaNodeChrome` 使用 `CanvasNodeHeader`。媒体 chrome 不进入 frame ShapeUtil/HTMLContainer，而是在 app-root viewport overlay 中按 `canvasDataNodes` 的实时 viewport bounds 渲染；原生 `{content}`、媒体 children、空态点阵和 GenerationPanel 保持不变。现有独立 data status badge 合并进 header，避免重复状态。

媒体 root overlay 与 passive header 均不接管 pointer，底层 tldraw frame/child 继续负责媒体节点的选中与拖拽。Header chrome 使用当前 camera zoom 缩放，保持 25% 等低倍视图下与原生 frame 完全成比例；resize 句柄保留 viewport 可点击尺寸。

Overlay 测试边界：`CanvasMediaNodeOverlay` 只验证 app-root 普通绝对定位 overlay 的 left/top/width/height、媒体 header 不输出 drag marker、无 interactive controls 和不复制媒体元素；overlay 与 passive header 完全 pointer-transparent，由底层 tldraw frame 负责选择与拖拽。空态点阵与 GenerationPanel 不纳入 overlay。

- [x] **步骤 4：验证**

运行 media chrome、data graph、GenerationPanel 聚焦测试。检查 root overlay 的层级、直接点击、选中、拖拽不被 overlay 吞掉。

### 任务 4：四类节点统一 resize 规则

**文件：**
- 创建：`src/components/canvas/canvas-node-resize-handle.tsx`
- 创建：`src/lib/canvas/canvas-node-resize.ts`
- 创建：`src/lib/canvas/canvas-node-resize.test.ts`
- 修改：`src/components/canvas/text-node-card.tsx`
- 修改：`src/components/canvas/script-node-card.tsx`
- 修改：`src/components/canvas/canvas-media-node-chrome.tsx`
- 修改：`src/components/canvas/ai-canvas.tsx`
- 删除：`src/components/canvas/text-node-resize-handle.tsx`
- 删除：`src/lib/canvas/text-node-resize.ts`
- 删除：`src/lib/canvas/text-node-resize.test.ts`

- [x] **步骤 1：编写尺寸规则红灯测试**

按 kind 测试屏幕 delta → 画布尺寸换算、zoom、最小宽高；文本兼容现有 160×130 下限，媒体和脚本使用各自安全下限。

- [x] **步骤 2：实现通用 handle 与纯函数**

Handle 只报告累计 `{x,y}` delta，支持 pointer 和方向键；Harness 回归测试确认连续 pointermove 使用累计 delta 时不会重复累加。Pointer drag 捕获并过滤发起 `pointerId`，第二触点不能移动或结束当前 resize。纯函数根据 `kind/initial/delta/zoom` 返回尺寸；不依赖 React/tldraw。

- [x] **步骤 3：四类接入**

Text/Script/Media 使用同一 handle；`ai-canvas.tsx` 读取当前 shape、调用纯函数并更新 `props.w/h`。媒体 overlay 保存 frame 的 world `size`，以捕获的初始尺寸和当前 zoom 计算，避免累计误差；更新 frame 后调用 `syncGeneratedMediaToCanvasFrame`，仅同步 generated image/video child，保留非 generated child。resize 后端口位置继续由既有 viewport bounds 同步，不新增第二套锚点逻辑。

- [x] **步骤 4：验证聚焦测试**

```powershell
npx vitest run src/lib/canvas/canvas-node-resize.test.ts src/components/canvas/canvas-node-shell.test.tsx src/components/canvas/canvas-media-node-chrome.test.tsx src/components/canvas/text-node-card.test.tsx src/components/canvas/script-node-card.test.tsx src/lib/canvas/data-graph.test.ts src/components/canvas/generation-panel.test.tsx
```

### 任务 5：集成门禁与真实产品验收

- [x] **步骤 1：全量自动化门禁**

```powershell
npm test
npx tsc --noEmit
npm run lint -- --quiet
npm run build
```

- [x] **步骤 2：真实浏览器场景**

在隔离数据目录的生产构建中创建 text/image/video/script 四类节点；检查统一 header/status、专属 body、footer/composer、四类 resize、端口位置、25% zoom、Agent rail 和 375/768/1280 响应式。

- [x] **步骤 3：独立审查**

先规格合规审查，再代码质量审查，最后运行 `/visual-qa` 双审查。任何阻塞项修复后重新捕获同构建证据。

## Team Staffing Recommendation

- `total_atomic_steps`: 17
- `file_independent_steps`: 2
- `cross_file_dependent_steps`: 15
- `dispatch_path_recommendation`: `legacy`
- `per_step_assignment`:
  - `task-1`: `unspecified-low`; `blockedBy: []`; shared API and tests.
  - `task-2`: `unspecified-low`; `blockedBy: [task-1]`; two existing cards depend on shared API.
  - `task-3`: `unspecified-low`; `blockedBy: [task-1]`; media overlay integration.
  - `task-4`: `unspecified-low`; `blockedBy: [task-2, task-3]`; unified resize touches all variants.
  - `task-5`: `quick`; `blockedBy: [task-4]`; verification only.
