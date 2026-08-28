# 项目、Agent 与模型工作台统一实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:test-driven-development 逐任务实现；主线程负责集成与最终验收。

**目标：** 完成画布恢复默认、项目级 Agent 隔离、项目/画布导航分层、连接绑定模型目录和单行模型列表。

**架构：** 画布启动策略在备份比较层输出可自动执行的安全动作；Agent 任务从 schema 到 API、Hook 和 sessionStorage 贯穿 `projectId`；模型目录条目增加连接归属与验证语义，选择器继续复用 DarkSelect，但采用紧凑单行呈现。

**技术栈：** Next.js 16、React 19、TypeScript、Vitest、Testing Library、tldraw。

---

## 文件结构

- `src/lib/canvas-backup/current-state.ts`：判定安全自动动作与真实冲突。
- `src/lib/canvas/backup-client.ts`、`src/components/canvas/ai-canvas.tsx`：执行自动发布/恢复。
- `src/lib/canvas-agent/task-schema.ts`、`task-machine.ts`、`task-store.ts`：项目作用域任务持久化。
- `src/app/api/agent/tasks/**`、`src/components/canvas-agent/**`：项目过滤与会话隔离。
- `src/components/canvas/canvas-project-header.tsx`、`tldraw-project-menu.tsx`：拆分项目和画布菜单。
- `src/lib/canvas/model-catalog.ts`、`src/components/canvas/canvas-toolbar.tsx`：连接归属、状态文案和筛选。
- `src/components/ui/dark-select.tsx`、`src/app/globals.css`：单行模型列表。

### 任务 1：安全自动恢复策略

- [ ] 在 `current-state.test.ts` 写失败测试：browser-new 返回自动发布动作；browser-empty 返回自动恢复动作；revision-mismatch 仍为阻塞冲突。
- [ ] 运行 `pnpm test -- src/lib/canvas-backup/current-state.test.ts`，确认失败原因是自动动作尚未实现。
- [ ] 在 `current-state.ts` 和启动客户端中实现最小自动动作，并保持 CAS/revision 校验。
- [ ] 运行同一测试确认通过，再运行 `canvas-recovery-gate.test.tsx`。

### 任务 2：Agent 项目隔离

- [ ] 在 `task-store.test.ts`、API route 测试和 `use-agent-tasks.test.ts` 写失败测试：列表、创建、运行历史都按 `projectId` 隔离。
- [ ] 运行聚焦测试确认旧代码泄露其他项目任务。
- [ ] 将 `projectId` 加入任务 schema、创建输入、存储筛选、API 查询和前端 Hook；sessionStorage key 改为项目级。
- [ ] 运行聚焦测试确认新项目为空、旧项目历史可恢复。

### 任务 3：项目与画布菜单分层

- [ ] 在 `canvas-project-header.test.tsx` 写失败测试：项目入口只含项目操作，画布入口只含画布操作。
- [ ] 运行测试确认当前单菜单结构失败。
- [ ] 实现两个独立菜单及关闭/焦点行为，并保持重命名、页面切换和新增页面逻辑。
- [ ] 运行组件测试确认通过。

### 任务 4：连接绑定的模型目录

- [ ] 在 `model-catalog.test.ts` 写失败测试：同 Base URL 不同连接不串目录；旧条目可迁移；只有当前连接确认的文本模型进入 Agent 列表。
- [ ] 在 `canvas-toolbar.test.tsx` 写失败测试：文案为“分类已确认”，新建连接不等于新增模型，拉取成功显示“连接已验证”。
- [ ] 增加连接归属字段和兼容解析；更新发现、确认、筛选和状态文案。
- [ ] 运行模型目录、工具栏、API 模型路由聚焦测试。

### 任务 5：单行模型列表

- [ ] 在 `dark-select.test.tsx`、`dark-select-style.test.ts` 写失败测试：选项有单行模型 ID、右侧描述和完整值 title。
- [ ] 更新 DarkSelect 结构和 CSS，使模型项 34–36px、单行省略、窄屏限宽。
- [ ] 运行 DarkSelect、文本节点和生成面板测试。

### 任务 6：集成验收

- [ ] 运行全部受影响测试。
- [ ] 运行 `pnpm test`、`pnpm lint`、`pnpm build`。
- [ ] 在桌面和 375px 窄屏验证六项用户场景，记录真实缺口，不以构建通过代替产品行为。

## 工作区约束

当前 `lhy-brand` 工作区已有大量用户未提交改动。只修改上述目标文件，不回退、不覆盖；为避免把用户改动混入提交，本轮不自动创建 Git commit。
