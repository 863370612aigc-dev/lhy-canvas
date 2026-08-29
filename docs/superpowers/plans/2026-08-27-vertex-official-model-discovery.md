# Vertex 官方模型实时发现实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 让 Vertex Express 的“拉取模型”按钮实时读取 Google 官方模型目录并自动进入正确的模型下拉列表。

**架构：** 在 `/api/models` 的 Vertex 分支增加服务端 Publisher Model 分页客户端，按请求 slot 过滤模型；失败时回退静态目录。前端把 `official` 结果视为可信目录并直接确认。

**技术栈：** Next.js Route Handler、TypeScript、Vitest、原生 fetch。

---

### 任务 1：服务端官方目录发现

**文件：**
- 修改：`src/app/api/models/route.test.ts`
- 修改：`src/app/api/models/route.ts`

- [x] 编写失败测试：覆盖分页、slot 分类、服务端 Key、no-store 和 fallback。
- [x] 运行 `pnpm vitest run src/app/api/models/route.test.ts`，确认测试因 Vertex 仍是 manual 而失败。
- [x] 实现最小 Vertex Publisher Model 客户端与过滤逻辑。
- [x] 重跑同一测试，确认通过。

### 任务 2：官方模型自动确认

**文件：**
- 修改：`src/components/canvas/canvas-toolbar.test.tsx`
- 修改：`src/components/canvas/canvas-toolbar.tsx`

- [x] 编写失败测试：`official` 模型写入目录后应已确认并进入对应下拉列表。
- [x] 运行聚焦测试并确认失败。
- [x] 把 `official` 发现结果加入可信来源，并显示实时拉取提示。
- [x] 重跑聚焦测试并确认通过。

### 任务 3：集成门禁

**文件：**
- 验证：本计划涉及的全部文件。

- [x] 运行 `pnpm vitest run src/app/api/models/route.test.ts src/components/canvas/canvas-toolbar.test.tsx src/lib/canvas/model-catalog.test.ts`。
- [x] 运行 `pnpm exec tsc --noEmit`、`pnpm lint`、`pnpm test` 和 `pnpm build`。
- [ ] 通过本机 `/api/models` 验证 Vertex 配置下的实时目录响应；若 Key 需要重新录入，明确停在用户输入 Key 的安全检查点。

