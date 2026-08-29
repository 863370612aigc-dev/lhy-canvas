# 画布节点独立拖动与文本发送栏实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 取消业务节点之间的隐式 Frame 嵌套，并让文本节点发送栏在视口同步中持续显示。

**架构：** 用一个纯函数模块定义业务 Frame 的子形状接收规则和历史误嵌套识别；`AsuiFrameShapeUtil` 只把这些规则接到 `tldraw`。悬浮面板的选择类型规则放在现有 `floating-panel.ts`，供视口同步统一使用。

**技术栈：** TypeScript、React 19、tldraw 5、Vitest 4、Next.js 16。

---

### 任务 1：锁定节点父子规则

**文件：**
- 创建：`src/lib/canvas/node-containment.ts`
- 创建：`src/lib/canvas/node-containment.test.ts`
- 修改：`src/components/canvas/ai-canvas.tsx:638-1042,5186-5200`

- [x] **步骤 1：编写失败的规则测试**

```ts
expect(canvasNodeChildAcceptance({ kind: "text-node" }, "image")).toBe(false)
expect(canvasNodeChildAcceptance({ kind: "image-holder" }, "image")).toBe(true)
expect(canvasNodeChildAcceptance({ kind: "image-holder" }, "frame")).toBe(false)
expect(findNestedCanvasNodeFrameIds(shapes)).toEqual(["shape:child"])
```

- [x] **步骤 2：运行测试验证失败**

运行：`pnpm exec vitest run src/lib/canvas/node-containment.test.ts`
预期：FAIL，模块或导出尚不存在。

- [x] **步骤 3：实现最小规则与迁移接线**

```ts
override canReceiveNewChildrenOfType(shape: TLFrameShape, type: TLShape["type"]) {
  const decision = canvasNodeChildAcceptance(shapeMeta(shape), type)
  return decision ?? super.canReceiveNewChildrenOfType(shape, type)
}
```

画布激活时以 `{ history: "ignore" }` 运行 `reparentShapes`，只处理嵌套在另一个业务 Frame 下的业务 Frame。

- [x] **步骤 4：运行规则测试验证通过**

运行：`pnpm exec vitest run src/lib/canvas/node-containment.test.ts`
预期：PASS。

### 任务 2：保留文本节点发送栏

**文件：**
- 修改：`src/lib/canvas/floating-panel.ts`
- 修改：`src/lib/canvas/floating-panel.test.ts`
- 修改：`src/components/canvas/ai-canvas.tsx:4486-4525`

- [x] **步骤 1：编写失败的选择类型测试**

```ts
expect(hasFloatingGenerationPanel("text")).toBe(true)
expect(hasFloatingGenerationPanel("holder")).toBe(true)
expect(hasFloatingGenerationPanel("video")).toBe(true)
expect(hasFloatingGenerationPanel("image")).toBe(false)
```

- [x] **步骤 2：运行测试验证失败**

运行：`pnpm exec vitest run src/lib/canvas/floating-panel.test.ts`
预期：FAIL，导出尚不存在。

- [x] **步骤 3：实现最小选择规则并接入视口同步**

```ts
export function hasFloatingGenerationPanel(kind?: string) {
  return kind === "holder" || kind === "video" || kind === "text"
}
```

`syncViewportUi` 使用该函数更新发送栏位置；尺寸栏更新继续限制为 `holder` 和 `video`。

- [x] **步骤 4：运行发送栏测试验证通过**

运行：`pnpm exec vitest run src/lib/canvas/floating-panel.test.ts`
预期：PASS。

### 任务 3：集成验证

**文件：**
- 验证：`src/components/canvas/ai-canvas.tsx`
- 验证：`src/lib/canvas/node-containment.ts`
- 验证：`src/lib/canvas/floating-panel.ts`

- [x] **步骤 1：运行受影响测试**

运行：`pnpm exec vitest run src/lib/canvas/node-containment.test.ts src/lib/canvas/floating-panel.test.ts src/components/canvas/text-node-composer.test.tsx`
预期：全部 PASS。

- [x] **步骤 2：运行静态与完整门禁**

运行：`pnpm exec tsc --noEmit`、`pnpm exec eslint src/components/canvas/ai-canvas.tsx src/lib/canvas/node-containment.ts src/lib/canvas/node-containment.test.ts src/lib/canvas/floating-panel.ts src/lib/canvas/floating-panel.test.ts`、`pnpm test`、`pnpm build`。
预期：退出码全部为 0。

- [ ] **步骤 3：真实界面验收**

桌面与 375px 窄屏分别验证：拖动节点贴近另一节点不会带动对方；选中文本节点后发送栏出现，画布平移/缩放和节点移动后仍跟随。
