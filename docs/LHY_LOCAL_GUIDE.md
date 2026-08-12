# LHY Canvas 本地使用与维护说明

## 1. 当前部署

- 产品名称：LHY Canvas
- 使用方式：Windows 本机单人
- 固定地址：`http://localhost:3001`
- 源码来源：`https://github.com/Asai2080/asui-canvas`
- 上游基线：`main`，提交 `5e11c353b47fe82bdc9962bf4658005fdc873b38`
- 本地分支：`lhy-brand`

界面品牌已经替换为 LHY Canvas，但项目内部的 `asui` 数据标记、浏览器存储键和 API 路由保持不变，避免破坏上游兼容性和已有画布数据。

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

- 画布结构：浏览器在 `http://localhost:3001` 来源下的本地数据库。
- 生成图片：项目目录的 `public/canvas-assets/`。
- Agent 任务、上下文和 Skill：项目目录的 `.asui-agent/`。
- 本地构建状态：项目目录的 `.lhy-canvas/`。

以上运行数据均已被 Git 忽略，不会进入品牌代码提交。

当前首版没有一键备份与恢复。不要随意清理浏览器站点数据，也不要删除 `public/canvas-assets/` 和 `.asui-agent/`。正式备份功能已列入下一阶段高优先级优化。

## 5. 常见问题

### 双击后提示端口 3001 被占用

如果提示正在运行的是 LHY Canvas，直接访问 `http://localhost:3001`。如果是其他程序，先关闭对应程序，再重新双击启动器。

### 页面打开后是空画布

先确认地址严格为 `http://localhost:3001`，不要改用其他端口、IP 地址或不同浏览器配置文件。

### 点击生成得到的是演示图

这是未配置真实图像 API 时的预期行为，不是故障。

### 首次启动时间较长

启动器需要下载依赖并执行生产构建。后续在源码和依赖未变化时会复用现有构建。

### 如何查看原项目与许可证

点击画布左上角 `LHY Canvas` 品牌条，打开“关于 LHY Canvas”。窗口中保留了原仓库与 MIT License 链接。

## 6. 上游更新

原项目远程仓库名为 `upstream`。更新前必须先备份画布数据并确认本地工作区干净。推荐让熟悉 Git 的人员或 Codex 完成合并、冲突检查、测试和重新构建，不要直接覆盖本地品牌分支。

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
