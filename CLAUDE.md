# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目

LHY Canvas：本机运行的 AI 图像 / 视频无限画布工作台。Next.js 16 App Router +
React 19 + TypeScript + tldraw 5 + Tailwind v4。所有数据留在本机，没有账号系统，
没有服务端多用户。界面语言是中文。

`AGENTS.md` 是 Codex 工具链（Sol / Luna 双模型）的协作规则，不适用于 Claude Code。

## 命令

```bash
npm run dev                  # 开发服务器
npm run start:one-click      # 一键启动（自动装依赖、建 .env.local、开浏览器），固定 localhost:3001
npm run lint                 # eslint
npm run build                # next build --webpack
npm test                     # vitest run
npm run test:coverage        # 带覆盖率阈值门禁

npx tsc --noEmit                                  # 类型检查（没有单独的 script）
npx vitest run src/lib/canvas/link-flow.test.ts   # 跑单个文件
npx vitest run src/lib/canvas -t "关键词"          # 按目录 + 用例名筛选
```

Node 要求 `^20.19.0 || >=22.12.0`。依赖用 npm（仓库里有 `package-lock.json`），
不要引入 pnpm——两者的 hoisting 行为不同，曾经因此出现过"npm 能编译、pnpm 报
TS2307"的问题。

### 提交前的五道门禁

改动完成后这五条都要绿，缺一条都不算做完：

```bash
npx eslint . && npx tsc --noEmit && npx vitest run && npx next build --webpack && npx vitest run --coverage
```

覆盖率阈值写在 `vitest.config.ts`，是**下限不是目标**：真实数字上去了可以提高它，
永远不要为了让红的跑通而调低。

## 绝对不能改名的标识符

这是本仓库最容易造成真实损失的一类改动。`asui-` 前缀看起来像是上游项目遗留的
旧名字，很容易被顺手改成 `lhy-`——**一改，用户已存的画布、节点、Agent 任务全部
读不出来。**

完整表格在 `docs/LHY_LOCAL_GUIDE.md`，包括：

- tldraw persistence key：`asui-ai-image-canvas-v1`、`asui-ai-image-canvas-v2:<id>`
- 节点 shape meta：`asuiNode`、`asuiMetaVersion`
- localStorage / sessionStorage 键：`asui-canvas:*`、`asui-ai-canvas:api-config`
- 磁盘目录：`.asui-agent/`、`.asui-codex/`
- 任务文件里的 `z.literal("asui-canvas-agent")` / `z.literal("asui-canvas")`
- 环境变量 `ASUI_*_ROOT_DIR`

CSS 类名（`.asui-node-frame`）、类型名（`AsuiFrameShapeUtil`）、常量名
（`ASUI_META_VERSION`）不影响数据，但对用户不可见，改了纯属噪音，一并保留。

真要改必须先写迁移（读旧键 → 写新键 → 保留回退 + "旧数据在新版本打开"的测试），
那是一个独立任务，不能顺带做。

同理，`LICENSE` 的 "Copyright (c) 2026 Asui Canvas contributors" 和关于对话框里
的"上游版本 Asui Canvas""基于 Asui Canvas 构建"是 MIT 许可义务，不是待清理的
品牌残留。

## 架构

### 规则模块与组件分离——本仓库的核心约定

判断逻辑抽成 `src/lib/**` 下的纯函数，组件只负责渲染与副作用。新增功能时**先建
规则模块再写组件**，不要把条件判断堆在 JSX 里。

规则模块的文档注释要写**为什么**，通常是"以前出过什么问题"，而不是复述代码在做
什么。现有模块里有大量这样的注释，照着写：

- `src/lib/canvas/selection-panels.ts` — 为什么清理选中状态要由一张表推导
- `src/lib/canvas/connector-motion.ts` — 为什么"不够丝滑"的根因是不连续点而非幅度
- `src/lib/canvas/link-flow.ts` — 为什么时长要按真实长度算而不是固定值
- `src/lib/canvas/usage-record.ts` — 为什么只记数量不记金额
- `src/lib/canvas/bulk-export/plan.ts` — 为什么按画布位置编号而不是点选顺序

测试断言**性质**而不是魔法数字（"边界处为零""没有逐像素跳变""峰值在中间"），
这样调参不必重写测试。

### 目录

```
src/app/api/**        路由处理器（服务端）
src/lib/canvas/**     画布规则模块（纯函数，测试最密集的地方）
src/lib/canvas-agent/ Agent 任务状态机、编排器、Skill、上下文快照
src/lib/server/**     provider 配置、密钥库、请求安全
src/components/canvas/ai-canvas.tsx   画布主组件，约 9000 行
```

`ai-canvas.tsx` 很大。改它之前先确认逻辑能不能抽进 `src/lib/canvas/`——大多数
情况可以。已有的模式：模块级辅助函数放在组件外，状态派生集中在 `syncSelection`，
浮层面板集中在 return 的尾部。

### 凭据边界

API Key 只存在当前浏览器标签的 `sessionStorage`，随请求临时传给服务端，
**不写入画布文件、不进备份包、不落 `.asui-agent/`**。Windows 上服务端用 DPAPI
保护本机密钥库（`src/lib/server/provider-vault.ts`）。

服务端响应经过 `publicProviderString` 之类的检查，确保 provider 返回的内容里
不会把密钥漏回浏览器。

### 写路由必须有同源守卫

应用监听在 localhost，用户浏览器里任何页面都能向它发请求。所有写方法
（POST/PUT/PATCH/DELETE）都要调 `validateSameOriginWrite` 或
`validateJsonSameOriginWrite`。

`src/app/api/write-route-guards.test.ts` 会枚举所有路由强制这条规则。唯二的豁免
是 `codex-tasks` 的 POST/PATCH 和 `codex-tasks/receive` 的 POST——它们由
`scripts/` 下的 Node 脚本从浏览器之外调用，加守卫会直接打断桥接。新增豁免必须
在那个测试的表里写清调用方是谁。

安全边界的完整说明见 `docs/SECURITY_BOUNDARIES.md`。

### 用户数据目录

`src/lib/canvas/user-data-root.ts` 统一解析数据根目录（可用
`LHY_CANVAS_DATA_DIR` 覆盖），并做符号链接 / 越界校验。新增数据区要在
`AREA_PARTS` 注册。

`vitest.setup.ts` 把所有测试指向临时目录——路由会把用量台账写盘作为副作用，
没有这层隔离，跑一次测试就会往开发机真实数据目录里追加记录。

### Agent 任务

`src/lib/canvas-agent/orchestrator.ts` 驱动状态机。一次请求内由
`runAgentTaskUntilYield` 连跑多个状态直到需要让出（`tick-loop.ts` 决定何时让出），
并通过 `task-resources.ts` 的请求内缓存共享磁盘读取。

那个缓存**只能是请求级的**：用户在两次运行之间改了 Skill 文件或画布内容，下一次
运行必须看到新的。

## 文档

- `docs/handoffs/2026-08-31-real-device-acceptance.md` — 真机验收清单，按改动分节。
  改了用户可见行为就往里加一节，只有用户能在真机上验的项才写进去。
- `docs/LHY_LOCAL_GUIDE.md` — 不可改名标识符表 + 本机使用说明
- `docs/SECURITY_BOUNDARIES.md` — 威胁模型、防护层、已知未覆盖项
- `docs/TECHNICAL_DESIGN.md`、`DESIGN.md` — 设计文档

## 与用户沟通

用户用中文，并且不是专业开发者。回复用中文，说清"改了什么、为什么、你需要验
什么"，不要堆术语。

有些事只有用户能做：真机验收（需要 Windows、真实 API Key、DPAPI 密钥库）、
判断视觉效果好不好看、判断交互顺不顺手。这类事不要声称已经验证过——说清楚哪些
是测试证明的，哪些需要他亲眼看。
