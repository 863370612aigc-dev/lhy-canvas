# 文字模型真实可用性检测实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 为当前文字连接提供逐模型真实推理检测，只把成功模型加入文字/Agent 下拉并允许一键设为默认。

**架构：** 新建纯服务端探测器和严格同源路由；模型目录保存脱敏健康状态；API 配置负责显式触发检测和默认模型切换；文字消费者只读取已确认且真实可用的模型。

**技术栈：** Next.js App Router、TypeScript、Zod、Vitest、React Testing Library、现有 Provider Vault 与模型目录。

---

### 任务 1：服务端单模型探测器

**文件：**
- 创建：`src/lib/server/text-model-health.ts`
- 创建：`src/lib/server/text-model-health.test.ts`
- 修改：`src/lib/server/provider-config.ts`
- 修改：`src/lib/server/provider-config.test.ts`

- [ ] 编写失败测试：覆盖 OpenAI 兼容成功、HTTP 失败、空文本、超时，以及按 ID 读取指定文字连接但不暴露 secret。
- [ ] 运行 `pnpm exec vitest run src/lib/server/text-model-health.test.ts src/lib/server/provider-config.test.ts`，确认因 API 缺失而失败。
- [ ] 实现最小协议请求、非空文本解析、脱敏错误和 `resolveProviderConnectionConfig(connectionId)`。
- [ ] 重跑相同测试并确认通过。

### 任务 2：安全健康检测路由

**文件：**
- 创建：`src/app/api/models/health/route.ts`
- 创建：`src/app/api/models/health/route.test.ts`

- [ ] 编写失败测试：严格接受 `{ connectionId, model }`，拒绝额外字段、未知连接和非文字连接，并返回统一健康结果。
- [ ] 运行 `pnpm exec vitest run src/app/api/models/health/route.test.ts`，确认失败原因是路由缺失。
- [ ] 实现同源校验、UUID/模型名校验、服务器连接解析和单次探测。
- [ ] 重跑路由测试并确认通过。

### 任务 3：模型目录健康状态

**文件：**
- 修改：`src/lib/canvas/model-catalog.ts`
- 修改：`src/lib/canvas/model-catalog.test.ts`

- [ ] 编写失败测试：未知状态默认不可用、成功状态可过滤、失败覆盖成功、连接配置变化可清空健康状态。
- [ ] 运行目录测试并确认正确失败。
- [ ] 增加 `ModelHealth`、`setCatalogEntryHealth`、`clearConnectionModelHealth` 和 `onlyAvailable` 查询选项。
- [ ] 重跑目录测试并确认通过。

### 任务 4：API 配置逐模型检测与一键默认

**文件：**
- 修改：`src/components/canvas/canvas-toolbar.tsx`
- 修改：`src/components/canvas/canvas-toolbar.test.tsx`
- 修改：`src/app/globals.css`

- [ ] 编写失败测试：文字模型行显示“未检测”，点击检测后显示“推理可用”，只有成功模型出现“设为默认”，保存后默认模型更新。
- [ ] 运行 toolbar 测试并确认正确失败。
- [ ] 实现单行检测状态、严格请求、目录更新、配置变更失效和一键保存默认模型。
- [ ] 重跑 toolbar 测试并确认通过。

### 任务 5：只向消费者暴露可用文字模型

**文件：**
- 修改：`src/components/canvas-agent/skill-picker.tsx`
- 修改：`src/components/canvas-agent/skill-picker.test.tsx`
- 修改：`src/components/canvas/ai-canvas.tsx`
- 修改：相关模型选择测试。

- [ ] 编写失败测试：分类已确认但未检测/失败的文字模型不可选，成功模型可选；没有成功模型时 Agent 使用本地规则。
- [ ] 运行聚焦测试并确认正确失败。
- [ ] 将文字模型查询切换为 `onlyAvailable`，图片和视频保持原逻辑。
- [ ] 重跑聚焦测试并确认通过。

### 任务 6：完整验收与部署

- [ ] 运行所有受影响测试和 `pnpm exec tsc --noEmit`。
- [ ] 运行 `pnpm test`、`pnpm lint`、`pnpm build`。
- [ ] 在桌面和 375px 浏览器中验证未知、失败、成功、设默认四个状态。
- [ ] 使用 `scripts/Start-LHYCanvas.ps1 -NoBrowser` 重建并重启 3001，检查 HTTP 200。

