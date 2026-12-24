# LHY Canvas

Plan shots, annotate frames and recover interrupted edits in a local canvas workspace.

[@863370612aigc-dev](https://github.com/863370612aigc-dev) maintains this downstream edition of
[Asui Canvas](docs/LHY_LOCAL_GUIDE.md) on the `lhy-brand` branch.

[Upstream baseline](https://github.com/863370612aigc-dev/lhy-canvas/commit/5e11c353b47fe82bdc9962bf4658005fdc873b38) · [MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

在同一张本地画布上拆分脚本、修改分镜、生成图片和视频。LHY 版保留了阿水画布的来源与许可，重点处理返工时容易出错的细节。

## Retry a missing shot without an API key

Imagine that frames 01 and 03 are ready while frame 02 is still rendering.
You edit the video prompt for shot 03. When frame 02 arrives, running the planner again
should create a video node **only for shot 02**. Both existing nodes should keep their
original numbers, and shot 03 should keep your edit.

**Try it on a phone or computer.** Download [the standalone HTML file](examples/storyboard-retry.html)
with GitHub’s **Download raw file** button and open it in a browser.
Edit the prompt for 03 and run the planner twice. Compare the node IDs after each pass.
The example uses the actual planning functions with simulated frame readiness. It never calls a model.

**手机试用**　下载[中英文离线示例](examples/storyboard-retry.html)，用浏览器打开。改写第 3 镜的提示词，再补齐第 2 镜。对比两轮节点 ID，检查手写提示词是否保留。无需安装依赖或输入密钥。

**Run the tests.** With Node 24 and pnpm 11, run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm exec vitest run examples/ --reporter=verbose
node examples/sync-storyboard-demo.mjs --check
```

After editing the planners, run `node examples/sync-storyboard-demo.mjs` to refresh the embedded code.
The rest of the HTML stays editable by hand.

[Read the three-shot example](examples/storyboard-retry.test.ts) · [Video planner](src/lib/canvas/storyboard-video-plan.ts) · [Recovery tests](src/lib/canvas-backup/restore.test.ts)

| 场景 | LHY 版的处理 | 可核对的改动 |
| --- | --- | --- |
| 第 2 镜还没出图 | 先处理 01 和 03，保留原镜号 | [分镜编号回归测试](https://github.com/863370612aigc-dev/lhy-canvas/commit/0df56880d7a6b9ad5140973eb16a2881bd3ea843) |
| 恢复备份时程序退出 | 记录恢复阶段，支持继续或回滚 | [两阶段恢复](https://github.com/863370612aigc-dev/lhy-canvas/commit/a645b09f6f1fcfae1261510ba72da0b7469c5d61) |
| 重新打开已提交的视频任务 | 优先读取任务记录的模型、时长和分辨率 | [参数恢复规则](src/lib/canvas/video-generation-parameters.ts) |

## 核心能力

- 无限画布：自由缩放、拖拽、多节点编排。
- 尺寸生图：创建任意尺寸的图片占位节点，输入提示词后直接填充。
- 画布原生批注：用手写、文字、箭头和图形在图片上标出修改意图。
- 精确改图：批注旁直接发起生成，传入原图与局部修改要求，尽量保留未标注区域。
- 版本链路：新版本保留在画布中，不覆盖原图，方便对比和回溯。
- Canvas Agent：在右侧工作栏把自然语言目标编译为可恢复的多步骤图片、改图和图生视频任务。
- 备份与恢复：一键导出带校验的画布备份包，导入前先预览，恢复中断后可明确继续或回滚。
- 无需 API Key 即可运行上面的分镜示例，或在本地查看项目与画布。

## 快速开始

### Windows 本机启动

推荐使用 Node.js 24 和 pnpm 11。项目的 Node.js 版本范围为 `^20.19.0 || >=22.12.0`。
双击根目录的 `Start LHY Canvas.bat`。启动器使用 pnpm 或 Corepack，按锁文件安装依赖，再构建和启动本机服务。
首次安装和构建需要联网。没有配置模型也能打开项目首页。

浏览器请使用 `http://localhost:3001`。更换协议、主机名或端口可能让同一浏览器显示不同的本地数据。
如果已有其他服务占用 3001，先检查占用情况。更新前请手动导出备份。

### 从终端运行

在项目根目录用上面的命令安装依赖，然后执行下面两行。上面的分镜示例可以在 Linux 运行，无需保存模型连接。模型连接面板的加密保存功能仅支持 Windows，详见[本机说明](docs/LHY_LOCAL_GUIDE.md)。

```sh
pnpm run build
pnpm run start --hostname 127.0.0.1 --port 3001
```

## 使用流程

1. 在首页选择「创建新项目」或打开已有项目，再选择「新建图片节点」。
2. 设置画布宽高，选中占位节点。
3. 如需实际出图，先设置可用的图像模型连接，再输入提示词并点击「生成图片」。
4. 选中图片后点击「AI 标注」，在需要修改的位置输入要求。
5. 点击批注旁的「生成」，得到一个可对比的新版本。

启用 Canvas Agent 后，顶部「画布 Agent」按钮会打开右侧多步骤任务栏。右侧 Agent 输入框用于多结果、跨图片和图生视频任务；画布底部原有悬浮输入框仍用于当前节点的快速生成和修改，两条链路互不替代。

更完整的操作说明见 [使用说明](docs/USAGE.md)。

## 备份与恢复

顶部工具栏的「备份与恢复」覆盖当前这张画布的快照、版本关系和它引用的本地图片、视频。

- 手动备份会先校验再下载 ZIP，同时在本机保留一份可复用的历史记录。
- 自动备份只在画布成功保存出新版本后触发，最多每 10 分钟合并一次，保留最新 5 份。
- 手动备份和「恢复前安全副本」不会被自动轮换删除；三类备份共用 5 GiB 存储上限。
- 恢复前先做零写入预览，确认后自动创建恢复前安全副本，再进入两阶段提交并校验版本号。
- 恢复被中断时会记录恢复日志，下次打开明确提示「继续恢复」或「回滚」。

备份不包含 Agent 任务、上下文、Skill、`.env` 文件、`.mcp.json`、API Key 和任何本机绝对路径。

新素材写入用户数据目录（Windows 默认 `%LOCALAPPDATA%\LHY Canvas`，可用 `LHY_CANVAS_DATA_DIR` 覆盖），不再写入 `public/`；历史 `/canvas-assets/<文件名>` 地址继续可读，旧文件不会被删除或搬移。

更完整的说明见 [本地使用与维护说明](docs/LHY_LOCAL_GUIDE.md)。

## API 配置与密钥安全

需要真实生成时，从「API 设置」进入连接面板，选择用途并按服务商要求填写配置。模型检测和生成可能产生费用。

在 Windows 下，本机服务可以加密保存模型连接。关闭浏览器标签页不会删除已保存的连接。
移除时请在面板中选择对应连接并点击「删除当前连接」。若使用环境变量，还需单独管理该配置。
请勿提交密钥、连接文件、个人素材、画布备份或包含用户信息的日志。仅在可信本机使用。

[连接存储实现](src/lib/server/provider-config.ts) · [图像请求检查](src/app/api/images/generate/route.ts)

## 技术栈

- Next.js 16 App Router + React 19 + TypeScript
- tldraw 无限画布
- Tailwind CSS v4 + shadcn/ui
- assistant-ui + Hugeicons
- Vitest + ESLint
- OpenAI-compatible Images API / OpenRouter 图像模型

架构、数据流、标注定位策略和安全边界见 [技术实现方案](docs/TECHNICAL_DESIGN.md)。

## Development and feedback

```sh
pnpm run lint
pnpm exec tsc --noEmit
pnpm exec vitest run
pnpm run build
```

For a reproducible bug, [open an issue in this repository](https://github.com/863370612aigc-dev/lhy-canvas/issues/new).
Include your OS, Node and pnpm versions, branch or commit, the smallest steps to repeat it, and expected vs. actual behavior.
For a shot-planning issue, the three-shot example above is a useful starting point.
Use synthetic inputs and remove credentials, local paths and client material. Please include a regression test with fixes where practical.

## 授权说明

本项目源码采用 [MIT License](LICENSE)。第三方依赖保留各自的授权条款；如用于生产环境，请特别确认 tldraw SDK 的当前授权要求。
