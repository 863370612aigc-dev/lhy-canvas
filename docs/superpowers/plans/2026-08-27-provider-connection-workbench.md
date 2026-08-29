# 模型连接工作台实现计划

> **面向 AI 代理的工作者：** 在当前会话内按 TDD 顺序执行。当前工作树包含用户与前序未提交改动，禁止回退、覆盖或提交不属于本计划的文件；因此本计划不执行 git commit。

**目标：** 提供可保存多组 URL/Key/模型的连接工作台，并在 Windows 使用 DPAPI 保护本机加密主密钥。

**架构：** 服务端新增持久连接注册表和公开 CRUD API，现有 `resolveProviderConfig(slot)` 只解析当前连接。前端把单配置表单改成“连接列表 + 编辑表单”，Google AI Studio 作为正式预设使用官方 OpenAI 兼容 Base URL。

**技术栈：** Next.js 16、React 19、TypeScript、Vitest、Node crypto、Windows DPAPI（PowerShell CurrentUser）。

---

### 任务 1：连接注册表与加密持久化

**文件：**
- 创建：`src/lib/server/provider-vault.ts`
- 创建：`src/lib/server/provider-vault.test.ts`
- 修改：`src/lib/server/provider-config.ts`
- 修改：`src/lib/server/provider-config.test.ts`

- [x] 编写失败测试：两条同槽连接可共存、激活后解析正确、更新换主机不复用 Key、加密文件不含明文、重新加载后恢复。
- [x] 运行 `pnpm vitest run src/lib/server/provider-vault.test.ts src/lib/server/provider-config.test.ts`，确认因注册表 API 缺失而失败。
- [x] 实现 AES-256-GCM 注册表、Windows DPAPI 主密钥包装、测试主密钥注入和原子写入。
- [x] 扩展 provider-config，保留旧单槽 API，同时提供连接 CRUD、激活和公开元数据。
- [x] 重跑两组测试并确认通过。

### 任务 2：连接 CRUD API

**文件：**
- 创建：`src/app/api/provider-connections/route.ts`
- 创建：`src/app/api/provider-connections/route.test.ts`

- [x] 编写失败测试：GET 不泄露 Key、POST 新建/更新、PATCH 激活、DELETE 精确删除、跨域和非 JSON 写入被拒绝。
- [x] 运行目标测试确认失败。
- [x] 实现严格 Zod 输入和同源写保护。
- [x] 重跑目标测试确认通过。

### 任务 3：Google AI Studio 预设与地址规范化

**文件：**
- 修改：`src/lib/canvas/provider-presets.ts`
- 修改：`src/lib/canvas/provider-presets.test.ts`
- 修改：`src/lib/server/provider-config.ts`
- 修改：`src/lib/server/provider-config.test.ts`
- 修改：`src/lib/canvas/api-config.ts`
- 修改：`src/lib/canvas/api-config.test.ts`

- [x] 编写失败测试：图片预设使用 `/v1beta/openai` 和 Gemini 图片模型；Google 根地址保存时规范化；未配置图片连接不默认为 `gpt-image-1`。
- [x] 运行目标测试确认预期失败。
- [x] 实现预设、规范化和空默认模型。
- [x] 重跑目标测试确认通过。

### 任务 4：多连接工作台 UI

**文件：**
- 修改：`src/components/canvas/canvas-toolbar.tsx`
- 修改：`src/components/canvas/canvas-toolbar.test.tsx`
- 修改：`src/app/globals.css`

- [x] 编写失败测试：加载多连接列表、点击连接会激活而不覆盖、点击“新建连接”得到空草稿、Google 预设填入正确 URL/模型、保存新增连接。
- [x] 运行组件测试确认预期失败。
- [x] 实现双栏工作台、窄屏堆叠、连接状态和明确的新建/删除/保存并启用操作。
- [x] 重跑组件测试确认通过。

### 任务 5：集成门禁与真实界面验收

**文件：**
- 验证以上改动文件，不新增生产行为。

- [x] 运行聚焦测试：provider vault/config/API、presets、toolbar、models、三类生成路由。
- [x] 运行 `pnpm exec tsc --noEmit`。
- [x] 运行 `pnpm lint`。
- [x] 运行 `pnpm test`。
- [x] 运行 `pnpm build`。
- [ ] 重启本地生产服务，确认 HTTP 200。
- [ ] 浏览器桌面验收：新建 Google AI Studio 和自定义图片连接、切换当前连接、确认表单值不串台。
- [ ] 浏览器窄屏验收：连接条、表单和主操作保持可见。

