# LHY Canvas 本地使用与维护说明

## 1. 当前部署

- 产品名称：LHY Canvas
- 使用方式：Windows 本机单人
- 固定地址：`http://localhost:3001`
- 源码来源：`https://github.com/Asai2080/asui-canvas`
- 上游基线：`main`，提交 `5e11c353b47fe82bdc9962bf4658005fdc873b38`
- 本地分支：`lhy-brand`

品牌层已全部替换为 LHY：包名、启动器、MCP 插件与工具名、文档与提示词。以下两类**刻意保留 `asui`**，不要"顺手改干净"。

### 一、持久化标识符——改了会让现存数据失效

| 标识符 | 存在哪里 | 改了会怎样 |
|---|---|---|
| `asui-ai-image-canvas-v1` | tldraw persistence key（legacy 画布） | 原有画布全部读不出来，界面变空白 |
| `asui-ai-image-canvas-v2:<id>` | 各项目的 persistence key | 同上，按项目失效 |
| `asuiNode` / `asuiMetaVersion` | 每个节点的 shape meta | 所有节点失去类型标记，占位节点、生成图、视频节点全部无法识别 |
| `asui-ai-canvas:api-config` | sessionStorage 键 | 当前标签页的 API 配置读不到 |
| `.asui-agent/` | 磁盘目录 | 已存的 Agent 任务、上下文、Skill 全部找不到 |
| `.asui-codex/` | 磁盘目录 | 已存的 Codex 任务队列找不到 |
| `z.literal("asui-canvas-agent")` | 每个任务文件里的 `source` 字段 | 已存任务通不过 schema 校验 |
| `z.literal("asui-canvas")` | Codex 任务文件的 `source` 字段 | 已存 Codex 任务通不过 schema 校验 |
| `asui-canvas:snap-mode` 等 | localStorage 键（吸附模式、Agent 侧栏宽度与执行模式） | 用户的界面偏好被重置 |
| `ASUI_AGENT_ROOT_DIR` 等环境变量 | 本机环境 | 已设置的覆盖静默失效，路径落到默认位置 |

真要改，得先写迁移：读旧键 → 写新键 → 保留回退，并覆盖"旧数据在新版本里打开"的测试。属于独立任务，不是改名能顺带做的。

CSS 类名（`.asui-node-frame` 等）、类型名（`AsuiFrameShapeUtil`）和常量名（`ASUI_META_VERSION`）不影响数据，但对用户不可见，改动纯属噪音，一并保留。注意 `ASUI_META_VERSION` 是**常量名**，它写出的 meta 键 `asuiMetaVersion` 属于上表，两者不要混淆。

### 二、上游 MIT 归属——改了会违反许可证

LHY Canvas 是 Asui Canvas（MIT）的下游构建。`LICENSE` 里的 `Copyright (c) 2026 Asui Canvas contributors`、"关于"弹窗里的"上游版本 Asui Canvas"和"基于 Asui Canvas 构建"必须保留——MIT 要求保留版权声明。

## 2. 启动与停止

日常启动有两个入口：

1. 双击 Windows 桌面上的 `LHY Canvas` 快捷方式。
2. 双击项目根目录的 `Start LHY Canvas.bat`。

第一次启动或源码变化后，启动器会自动安装锁定依赖并生成生产构建，耗时会比日常启动长。页面准备完成后会自动打开默认浏览器。

停止服务：回到标题为 `LHY Canvas` 的终端窗口，按 `Ctrl+C`，或直接关闭该窗口。

### 固定端口规则

LHY Canvas 始终使用 `localhost:3001`。如果检测到同一个 LHY Canvas 已经运行，启动器只会打开现有页面；如果端口被其他程序占用，启动器会明确报错并停止，不会自动切换端口。

固定端口是数据安全措施。浏览器会按“协议 + 主机 + 端口”隔离本地画布数据，换端口后会出现一套新的空画布，看起来像原数据丢失。

## 3. 演示模式与真实 API

本次交付默认使用项目内置演示生成器：

- 可以体验创建图片节点、输入提示词、生成演示图、批注修改和版本对比。
- 演示图不是外部 AI 模型生成结果，不能用于判断真实模型画质。
- 本轮未配置、保存或验证任何真实 API Key。

以后需要接入真实模型时，在应用内打开“API 配置”填写服务商地址、模型名和 API Key。不要把 API Key 写入源码、文档、聊天记录或提交到 Git。当前项目会把 Key 保存在浏览器标签页的 `sessionStorage`，关闭标签页后失效。

## 4. 数据保存位置

- 画布结构：浏览器在 `http://localhost:3001` 来源下的 IndexedDB（由 tldraw 写入，不是 `localStorage`）。
- 新生成的图片和视频：`%LOCALAPPDATA%\LHY Canvas\data\canvas-assets\`，文件名是内容哈希。
- 当前画布的本机副本：`%LOCALAPPDATA%\LHY Canvas\data\current\`。
- 备份包：`%LOCALAPPDATA%\LHY Canvas\backups\` 下按 `manual`、`automatic`、`pre-restore` 分类存放的 ZIP。
- 历史遗留素材：项目目录的 `public/canvas-assets/`，继续可读，不会被自动删除或搬移。
- Agent 任务、上下文和 Skill：项目目录的 `.asui-agent/`。
- 本地构建状态：项目目录的 `.lhy-canvas/`。

用户数据目录位于程序目录之外，重新构建或更新源码不会覆盖它。需要换位置时可以设置环境变量 `LHY_CANVAS_DATA_DIR` 指向一个绝对路径；该目录不允许放在项目目录、`public`、`.next` 或 `node_modules` 里面，也不允许经过符号链接或目录联接。

项目目录内的运行数据均已被 Git 忽略，不会进入品牌代码提交。

## 5. 备份与恢复

点击顶部工具栏的「备份与恢复」打开面板。这里的“项目”指当前这一张画布：备份包含画布快照、版本关系（`versionId` / `parentVersionId`）和画布引用到的本地图片、视频。

**不包含**：Agent 任务、上下文和 Skill，`.env` 系列文件，`.mcp.json`，工作区路径配置，API Key，以及任何本机绝对路径。备份包可以安全转交给他人，不会泄露本机目录结构或密钥。

### 手动备份

点击「立即备份并下载」。系统会先校验再下载一个 ZIP，文件名形如 `LHY-Canvas-manual-<时间戳>-<短哈希>.zip`。同一份备份同时保留在本机备份目录里，可在历史列表中复用。

### 自动备份

画布成功保存出新版本后才会触发自动备份，并且：

- 最多每 10 分钟合并一次，内容未变化时不会重复生成。
- 只保留最新 5 份自动备份。
- 手动备份和恢复前安全副本永远不会被自动清理删除。
- 三类备份共用 5 GiB 上限；空间不足时会明确报错，而不是静默删除。

自动备份失败不会影响当前画布，但会在界面上显示，不会被隐藏。

### 恢复

1. 在历史列表中选择一份备份，或用「选择 ZIP 文件」导入外部备份包。
2. 系统先做预览：校验完整性、检查版本闭合、列出图片和视频数量与警告。预览阶段不写入任何现有数据。
3. 确认恢复后，系统会先为当前画布创建一份「恢复前安全副本」，再提交恢复。
4. 浏览器载入目标画布并重新校验版本号，一致才算完成。

恢复过程中画布编辑、自动保存和 Agent 写入会暂停。如果中途关闭页面或重启服务，下次打开会明确提示「继续恢复 / 回滚」，不会留下一半新一半旧的混合状态。

### 冲突处理

如果浏览器里的画布和本机安全副本不一致，启动时会弹出不可跳过的选择框，写入保持暂停，直到你选择「使用浏览器画布」或「使用本机安全副本」。两个选项都会写明各自会覆盖哪一边。

### 不受支持的浏览器

Windows 上的 Edge 和 Chrome 支持选择持续保存文件夹。不支持目录选择的浏览器（例如 Firefox）仍可使用完整的 ZIP 下载与导入流程，只是没有“选定文件夹自动同步”这一项。

### 仍然需要注意

备份只覆盖画布本身。清理浏览器站点数据仍会清空当前画布，请先做一次手动备份；也不要手动删除 `public/canvas-assets/` 和 `.asui-agent/`。

## 6. 常见问题

### 启动器提示 Node.js 版本不满足要求

本项目锁定的依赖要求 Node.js `^20.19.0 || >=22.12.0`，也就是 20.19.0 及以上的 20.x，或 22.12.0 及以上。21.x 与 22.0–22.11 不受支持。提示中会写明当前版本，安装 Node.js 22.12 LTS 或更高版本后重新双击即可。

### 双击后提示端口 3001 被占用

如果提示正在运行的是 LHY Canvas，直接访问 `http://localhost:3001`。如果是其他程序，先关闭对应程序，再重新双击启动器。

### 页面打开后是空画布

先确认地址严格为 `http://localhost:3001`，不要改用其他端口、IP 地址或不同浏览器配置文件。

### 点击生成得到的是演示图

这是未配置真实图像 API 时的预期行为，不是故障。

### 首次启动时间较长

启动器需要下载依赖并执行生产构建。后续在源码和依赖未变化时会复用现有构建。

### 打开后要求“选择要保留的画布”

这表示浏览器里的画布和本机安全副本不一致，属于保护机制而不是故障。看清两个选项下方写明的覆盖方向再选择；在选择之前不会写入任何一边。

### 提示上次恢复没有完成

上次恢复在校验完成前被打断。按提示选择「继续恢复」或「回滚」即可，两个方向都会回到一个完整的画布，不会停在中间状态。

### 如何查看原项目与许可证

点击画布左上角 `LHY Canvas` 品牌条，打开“关于 LHY Canvas”。窗口中保留了原仓库与 MIT License 链接。

## 7. 上游更新

原项目远程仓库名为 `upstream`。更新前必须先用「备份与恢复」做一次手动备份并确认本地工作区干净。推荐让熟悉 Git 的人员或 Codex 完成合并、冲突检查、测试和重新构建，不要直接覆盖本地品牌分支。

用于核对的只读命令：

```powershell
git status --short --branch
git fetch upstream main
git log --oneline --decorate --max-count 10 upstream/main
```

每次合并上游后必须重新执行：

```powershell
npm ci
npm run lint
npm test
npm run build
```

如果 `npm ci` 提示锁文件与 `package.json` 不同步，应先审查依赖变化，再修复锁文件；不要忽略错误继续启动。
