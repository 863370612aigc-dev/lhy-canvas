# 画布比例与流光连线实现计划

> **面向 AI 代理的工作者：** 使用当前会话按复选框执行，严格保留现有未提交改动。

**目标：** 让缩小画布时的节点输入框、工具栏、连线和右侧 Agent 面板保持协调，并提供直接拖拽调整入口。

**架构：** 保持 tldraw 画布与 viewport chrome 两层结构。使用 tldraw 已提供的 `--tl-zoom` 只缩放节点附属 composer；顶部/底部 chrome 使用更紧凑的固定可读尺寸；Agent 继续使用现有宽度状态和键盘/指针拖动逻辑。

**技术栈：** Next.js 16、React 19、tldraw 5、SVG/SMIL、Tailwind v4 + 全局设计 token、Vitest。

---

### 任务 1：缩放比例与可拖拽 composer

**文件：** `DESIGN.md`、`src/app/globals.css`

- [x] 让 composer 消费相机缩放状态，低倍率时按比例缩小但保留最低可操作尺寸。
- [x] 为 composer 增加右下角双向 resize，限制最小/最大尺寸。
- [x] 将顶部和底部工具栏 token 收紧到紧凑桌面规格。
- [x] 在 25%、72%、100% 三档缩放下验证 bounding box。

### 任务 2：无圆点流星连线

**文件：** `src/components/canvas/canvas-node-link-layer.tsx`、`src/components/canvas/canvas-node-link-layer.test.tsx`、`src/app/globals.css`

- [x] 先把测试改为要求 0 个 terminal circle、1 个尖头尖尾 comet shape，并确认旧实现失败。
- [x] 删除端点圆点，用沿贝塞尔路径运动的双尖流星形状替换圆头 dash。
- [x] 保留 carrier/aura、数据类型颜色、stale/missing 和 reduced-motion 行为。

### 任务 3：Agent 直角贴边侧栏

**文件：** `DESIGN.md`、`src/app/globals.css`

- [x] 侧栏贴齐右边与上下边，取消圆角和外边距，只保留左分割线。
- [x] 将左侧 resize handle 做成可见、可聚焦、整高命中区。
- [x] 保留现有 360-820px clamp、localStorage 恢复和方向键调整。

### 任务 4：验证

**文件：** 现有相关测试；仅在缺口明确时补测试。

- [x] 运行 link、floating panel、Agent layout、toolbar、generation panel 相关 Vitest。
- [x] 运行 TypeScript、ESLint、Next 生产构建。
- [x] 使用真实浏览器在 1280x720、768x720、375x720 验证缩放、resize、连线运动、Agent 拖动。
- [x] 运行独立视觉 QA；最终同构建截图集通过。
