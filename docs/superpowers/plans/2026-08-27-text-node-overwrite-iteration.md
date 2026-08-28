# 文本节点覆盖迭代实现计划

> **面向 AI 代理的工作者：** 在当前会话内按 TDD 顺序执行。当前工作树包含用户与前序未提交改动，禁止回退、覆盖或提交不属于本计划的文件；因此本计划不执行 git commit。

**目标：** 让文本节点以“正文唯一结果 + 当前文本引用 + 修改意见”的方式在原节点内循环覆盖生成。

**架构：** 新增一个纯函数模块管理草稿恢复、当前正文上下文和生成成功后的元数据，避免把迭代规则继续堆进 `ai-canvas.tsx`。`TextNodeComposer` 只负责显示实时“当前文本”引用并保持输入/发送语义；`ai-canvas.tsx` 接线到 tldraw 当前节点和文本 API。

**技术栈：** TypeScript、React 19、tldraw 5、Vitest 4、Testing Library、Next.js 16。

---

### 任务 1：锁定文本迭代状态规则

**文件：**
- 创建：`src/lib/canvas/text-node-iteration.ts`
- 创建：`src/lib/canvas/text-node-iteration.test.ts`

- [ ] **步骤 1：编写失败测试**

测试旧 `composerPrompt` 不回填、带 `composerPromptPending` 的草稿会恢复、当前正文排在外部上游之前并去重、成功元数据清空草稿且覆盖 `content`/`prompt`。

- [ ] **步骤 2：验证红灯**

运行：`pnpm exec vitest run src/lib/canvas/text-node-iteration.test.ts`
预期：FAIL，模块尚不存在。

- [ ] **步骤 3：实现最小纯函数**

导出 `getPendingTextComposerPrompt`、`buildTextIterationContext` 和 `completeTextIterationMeta`；所有输入先 trim，空文本不进入上下文，保持当前正文优先且去重。

- [ ] **步骤 4：验证绿灯**

运行同一测试，预期全部 PASS。

### 任务 2：让发送栏显示实时当前文本引用

**文件：**
- 修改：`src/lib/canvas/composer-sources.ts`
- 修改：`src/lib/canvas/composer-sources.test.ts`
- 修改：`src/components/canvas/text-node-composer.tsx`
- 修改：`src/components/canvas/text-node-composer.test.tsx`

- [ ] **步骤 1：编写失败测试**

为 `ComposerTextSource` 增加可选 `label`；验证 `currentContent` 显示为“当前文本”图标、正文更新后摘要同步、只有当前文本且没有修改意见时发送按钮禁用。

- [ ] **步骤 2：验证红灯**

运行：`pnpm exec vitest run src/lib/canvas/composer-sources.test.ts src/components/canvas/text-node-composer.test.tsx`
预期：新断言因缺少标签和 `currentContent` 属性失败。

- [ ] **步骤 3：实现最小 UI**

`TextNodeComposer` 把当前正文作为首个不可移除文本 source；外部上游保持原序。发送条件仍由修改意见或外部上游决定，不把当前正文视为新输入。

- [ ] **步骤 4：验证绿灯**

运行同一测试，预期全部 PASS。

### 任务 3：接入画布覆盖生成循环

**文件：**
- 修改：`src/components/canvas/ai-canvas.tsx`

- [ ] **步骤 1：接入纯函数和实时正文状态**

`syncSelection` 从选中文本节点读取 `content`；文档变化时更新 `selectedTextContent`。选中节点时用 pending 标记恢复草稿。

- [ ] **步骤 2：接入请求与成功写回**

生成前从 tldraw 读取最新正文，以 `buildTextIterationContext` 组合当前正文和外部上游。成功后用 `completeTextIterationMeta` 覆盖结果、清空草稿；失败路径不改变二者。

- [ ] **步骤 3：运行受影响测试**

运行：`pnpm exec vitest run src/lib/canvas/text-node-iteration.test.ts src/lib/canvas/composer-sources.test.ts src/components/canvas/text-node-composer.test.tsx src/components/canvas/text-node-card.test.tsx`
预期：全部 PASS。

### 任务 4：完整验证和真实界面验收

**文件：**
- 验证：上述所有修改文件

- [ ] **步骤 1：运行完整门禁**

运行：`pnpm test`、`pnpm lint`、`pnpm build`；预期测试与构建退出码 0，Lint 无新增错误。

- [ ] **步骤 2：重启生产服务并验证真实 API 循环**

在隔离测试画布中完成首次生成与修改生成，验证第二次结果覆盖同一节点且没有新增文本节点。

- [ ] **步骤 3：桌面与 375px 验收**

确认一个可见 `文本 Prompt`、一个“当前文本”引用、修改意见输入和发送按钮均可操作；正文编辑后引用摘要同步。
