# 真实多项目主页、Google 双协议与 Agent 文本框设计规格

日期：2026-08-28  
状态：待用户审查  
范围：本阶段只定义并实现方案 A，不扩展到永久删除、云同步或多人协作。

## 1. 目标与验收口径

本次改造同时解决三个相互关联但可独立验收的问题：

1. 将当前单画布入口改造成真实多项目产品：首页能创建、查看并重新打开不同项目；各项目的画布、备份和工作区写入互不覆盖。
2. 将 Google AI Studio、Vertex 项目 API Key、Vertex Express 明确拆成不同连接类型，阻止 Base URL、Key 和请求协议混用，并把 403 等错误翻译成可操作的中文原因。
3. 让 Agent 在画布上生成的提示词文本框支持拖拽缩放和双击编辑，同时保留 Agent 节点身份、连线和后续执行能力。

验收不能只以构建或单元测试通过为准。必须在真实浏览器中完成一个桌面尺寸和一个窄屏尺寸的操作验证，并确认旧画布仍能打开。

## 2. 当前问题与设计约束

### 2.1 单项目状态会发生覆盖

当前 `/` 直接加载画布，并使用固定的 `CANVAS_PERSISTENCE_KEY`。项目名只是画布文档元数据，不是项目索引。当前状态、备份、恢复日志和工作区镜像也按单一“当前画布”组织，因此只添加一个项目列表外壳并不等于真实多项目。

### 2.2 Google 的域名相似，但协议不同

Google AI Studio 的 OpenAI 兼容接口使用 `generativelanguage.googleapis.com/v1beta/openai`，以 Bearer Key 调用 `/images/generations`。Vertex 的原生接口使用 `aiplatform.googleapis.com`，以 `generateContent` 路径调用。Vertex 又分为项目级路径和 Express 路径；两者不能仅凭同一个 Base URL 自动猜测。

### 2.3 Agent 提示词节点目前只读

`agent-prompt` 形状目前渲染为静态 HTML，且隐藏 tldraw 原生缩放手柄。它没有文本节点已有的编辑器和自定义缩放逻辑，因此双击和拖拽边角都不会进入预期行为。

## 3. 多项目数据模型与路由

### 3.1 路由

- `/`：项目主页。
- `/projects/[projectId]`：指定项目的画布。
- 画布左上角项目菜单提供“回到主页”“全部项目”“创建新项目”。
- “回到主页”和“全部项目”在本阶段都返回 `/`；保留两个文案是为了匹配用户参考图和后续扩展筛选页。

### 3.2 项目索引

新增服务端维护的项目索引，只保存项目级轻量信息：

```ts
type ProjectRecord = {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  persistenceKey: string
  thumbnail?: {
    kind: "asset"
    ref: string
  }
  legacy?: boolean
}
```

项目索引不得保存完整画布快照、Base64 媒体、绝对工作区路径、Provider Key、会话信息或任意环境变量。`projectId` 必须由服务端生成并校验为安全的不可穿越标识。

### 3.3 旧画布迁移

首次读取项目索引且尚无索引时，创建一个 `legacy` 项目记录：

- 它继续使用现有固定 `CANVAS_PERSISTENCE_KEY`，不复制、不重写原 IndexedDB 数据。
- 默认名称优先读取旧画布文档中的项目名；读取不到时显示“原有画布”。
- 旧数据迁移只登记引用，不删除旧键。
- 新项目使用 `asui-ai-image-canvas-v2:<projectId>` 形式的独立持久化键。

这样即使新主页发生回滚，旧入口仍有原始数据可恢复。

### 3.4 服务端项目隔离

所有原来表示“当前画布”的服务端路径都必须显式接收并验证 `projectId`，再落入项目命名空间。目标结构为：

```text
data/
  projects/<projectId>/current/state.json
  projects/<projectId>/journals/...
  projects/<projectId>/staging/...
backups/
  projects/<projectId>/<reason>/<backupId>.zip
```

媒体仍可继续使用内容寻址存储 `data/canvas-assets/<sha256>.<ext>`，因为相同内容可安全去重；项目索引只引用资源，不拥有或删除共享资源。本阶段因此不提供“永久删除项目”，避免误删仍被其他项目引用的素材。

用户选择的外部工作区保持一个根目录，但镜像写入增加项目子目录：

```text
<workspace>/projects/<projectId>/images
<workspace>/projects/<projectId>/videos
<workspace>/projects/<projectId>/notes
```

旧项目第一次写入前不得自动搬动已有根级 `images/videos/notes`；旧路径继续只读兼容，新写入进入项目子目录，并在 UI 中明确显示当前项目。

### 3.5 项目主页行为

- 左侧固定栏：品牌、创建新项目、首页、项目。
- 主区域：新建画布卡片、最近项目卡片、查看全部入口。
- 项目卡片显示缩略图或占位图、项目名、最近更新时间；点击后进入对应画布。
- 新建项目使用可编辑默认名并立即创建空画布，失败时不得留下半初始化记录。
- 打开项目时更新 `updatedAt`；仅浏览主页不改变排序。
- 首页在窄屏下折叠侧栏，但创建、打开旧项目仍可达。

本阶段不做永久删除、云端账号同步、项目复制、项目分享、跨项目素材清理。

## 4. Google 连接类型与防混用

界面不再使用一个模糊的“Google Vertex”选项。明确提供以下三种连接类型，其中前两种对应用户现有的两把 Key。

### 4.1 Google AI Studio / Gemini API

适用于从 Google AI Studio 或 Gemini API 控制台获得的 Key。

```text
连接类型：Google AI Studio / Gemini API
协议：OpenAI compatible
Base URL：https://generativelanguage.googleapis.com/v1beta/openai
鉴权：Authorization: Bearer <AI Studio Key>
图片端点：/images/generations
首选兼容模型：gemini-2.5-flash-image
```

用户原来只填 `https://generativelanguage.googleapis.com` 时，保存前应规范化为完整 Canonical Base URL，而不是把裸域名直接拼接图片路径。界面展示并保存完整地址；用户一般不需要手工改动。

根据 Google 当前 OpenAI 兼容文档，图片生成明确列出的模型包括 `gemini-2.5-flash-image` 和 `gemini-3-pro-image-preview`。模型目录可以刷新，但默认值不能继续假设未在该接口文档中列出的模型一定可用。

### 4.2 Google Vertex（项目 API Key）

适用于用户现有 ComfyUI “Google Vertex Text Image” 工作流的 Key。现有工作流证据显示它使用项目级 Vertex 路径，而不是 Express 路径。

```text
连接类型：Google Vertex（项目 API Key）
协议：Vertex project API key
Base URL：https://aiplatform.googleapis.com
Project ID：neat-gasket-504407-s6
Location：global
鉴权：x-goog-api-key: <Vertex project key>
模型：gemini-2.5-flash-image
请求路径：/v1/projects/<projectId>/locations/<location>/publishers/google/models/<model>:generateContent
```

这里 Base URL 不需要换域名；需要更新的是 Canvas Studio 的连接类型和请求路径。项目 ID、Location 和 Key 缺一不可。该 Key 是否最终成功还取决于它所属项目的 Vertex AI API、IAM/API Key 限制和结算状态，不能仅凭“Key 还在”判定可用。

### 4.3 Google Vertex Express

仅适用于明确从 Vertex Express 模式取得的 Express Key。

```text
连接类型：Google Vertex Express
协议：Vertex Express
Base URL：https://aiplatform.googleapis.com
鉴权：x-goog-api-key: <Express Key>
请求路径：/v1/publishers/google/models/<model>:generateContent
```

Express 不需要 `projectId/location`。现有项目 API Key 不得自动塞进 Express 连接；旧的 `vertex-express` 连接保留但标记“需要核对”，不静默转换。

### 4.4 UI 防混用规则

- 选择连接类型后锁定协议和 Canonical Base URL，只允许在“高级设置”中查看，不允许任意协议共用一个输入框。
- AI Studio 不显示 Project ID 和 Location。
- Vertex 项目 API Key 必须填写 Project ID 和 Location。
- Vertex Express 不显示 Project ID 和 Location，并在 Key 输入旁标明“仅限 Express Key”。
- Key 继续进入现有服务端加密保管流程；浏览器响应、日志、项目索引、备份和错误详情都不得返回或打印 Key。
- 连接记录保存 `providerKind`，而不是仅靠 Base URL 推断协议。
- 现有连接迁移时，只有能被当前协议字段唯一识别的记录才自动归类；其余显示“需要核对”，禁止直接用于生成。

建议的判别顺序：

1. Base URL 包含 `/v1beta/openai`：AI Studio。
2. 已保存 `projectId/location`：Vertex 项目 API Key。
3. 明确保存为 `vertex-express`：Vertex Express。
4. 只有 `aiplatform.googleapis.com + Key` 且无其他字段：无法可靠判断，必须让用户选择，不自动猜。

### 4.5 连接测试与明确报错

“测试连接”应使用非图片生成的最小请求，避免为了验证 Key 产生一张计费图片：

- AI Studio：读取该 Key 可见的模型目录，并验证目标模型是否存在。
- Vertex 项目 API Key：对完整项目路径调用轻量模型能力探测或 `countTokens`。
- Vertex Express：对 Express 路径调用对应的轻量探测或 `countTokens`。

服务端统一解析 Google 的结构化错误，并返回安全错误码和中文动作，不透传原始 HTML 或可能含敏感信息的上游正文：

| 场景 | 用户可见结论 | 下一步动作 |
| --- | --- | --- |
| AI Studio Key 配到 Vertex | Key 类型与当前连接不匹配 | 改选 Google AI Studio，不要换 Key 文本 |
| 项目 Vertex Key 配到 Express | 当前 Key 需要 Project ID/Location | 改选 Google Vertex（项目 API Key） |
| `SERVICE_DISABLED` | 当前 Google Cloud 项目未启用 Vertex AI API | 在该项目启用 API 后重试 |
| `CREDENTIALS_MISSING` / 401 | 未收到有效凭据 | 重新保存正确连接的 Key |
| 403 IAM | Key 已识别但无调用权限 | 检查项目角色、API Key 限制和服务账号/用户权限 |
| 403 billing/quota | 项目结算或配额阻止请求 | 检查结算账号、配额和区域支持 |
| 模型不存在或区域不支持 | 当前模型/Location 组合不可用 | 刷新模型目录或改用支持的模型/区域 |

图片生成接口在发起上游请求前必须再次校验 `providerKind`、Base URL、必需字段和端点形状，不能只依赖前端表单。

## 5. Agent 提示词文本框

### 5.1 保留形状身份

不把 `agent-prompt` 强制转换成普通文本节点。新增专用 `AgentPromptCard` 渲染层，继续读取和写入 `agentPromptContent`，以保持 Agent 元数据、连接器识别和后续命令兼容。

### 5.2 双击编辑

- 双击文本正文进入编辑态；单击仍用于选择和拖动节点。
- 编辑态使用多行 textarea，初始值为当前 `agentPromptContent`。
- `Ctrl+Enter` 或失焦保存；`Esc` 放弃本次改动。
- 保存时只更新当前节点内容，不创建新节点，不改变节点坐标、父子关系或连线。
- 文本为空时允许保存为空，但保留可再次双击的占位提示。
- 编辑态阻止画布拖拽事件吞掉光标、选择和中文输入法组合事件。

### 5.3 缩放

- 为 Agent 文本框启用与普通文本节点一致的自定义缩放手柄。
- 宽高按画布 zoom 做坐标换算，设置最小宽高，允许纵向和横向放大。
- 缩放只更新该节点尺寸，不推挤、自动分组或重设其他业务节点。
- 长文本在固定尺寸内滚动；放大后可见区域同步增加。
- 节点在 25% 缩放、普通桌面缩放和窄屏 Agent 展开状态下都能抓到手柄。

## 6. 实现顺序与测试策略

采用测试先行，每一阶段先写失败测试，再写最小实现：

1. 项目模型与 API：项目索引、ID 校验、legacy 登记、原子创建、项目级路径隔离。
2. 路由与主页：主页卡片、新建/打开项目、画布菜单、旧项目直达。
3. 画布项目上下文：动态 persistence key、项目级备份/恢复/镜像参数贯通。
4. Google 连接 schema：三种 provider kind、旧连接迁移、Canonical Base URL、服务端校验。
5. Google 请求与错误：三种端点构造、非生成式测试连接、结构化错误翻译和密钥脱敏。
6. Agent 提示词卡：双击编辑、保存/取消、缩放、事件隔离。
7. 受影响测试通过后运行完整门禁，再做浏览器验收。

最低测试覆盖：

- 两个新项目保存不同节点后互不串数据。
- legacy 项目不复制旧 IndexedDB 数据也能打开。
- 备份列表、当前状态、恢复日志按 `projectId` 隔离。
- 非法或穿越型 `projectId` 被服务端拒绝。
- AI Studio 裸域名规范化为完整 `/v1beta/openai`。
- 三种 Google 连接分别构造正确的鉴权头和路径。
- 项目 Key 误配 Express 时在上游调用前被阻止。
- 错误响应不包含 Key、绝对路径或原始敏感正文。
- Agent 节点双击编辑、`Ctrl+Enter`、失焦、`Esc` 和缩放行为。
- 编辑/缩放后 Agent 节点连线和坐标保持稳定。

浏览器验收：

1. 桌面尺寸：首页创建项目 A、项目 B；分别输入不同内容，来回打开后内容不串。
2. 桌面尺寸：从项目菜单回主页，再打开原有 legacy 项目，确认原画布仍在。
3. 桌面尺寸：分别保存 AI Studio 和 Vertex 项目连接，只在本机 UI 输入 Key；测试结果明确显示协议、模型和可操作错误。
4. 桌面尺寸：Agent 创建提示词节点，拖大、拖窄、双击编辑、保存、取消，确认连线不丢。
5. 窄屏尺寸：主页项目卡片可打开，画布 Agent 侧栏展开时节点编辑器和缩放手柄仍可达。

## 7. 数据安全与回滚

- 开始代码迁移前先对当前画布创建一次可验证备份；失败则停止项目级路径迁移。
- 不修改或删除旧持久化键，直到 legacy 项目经过真实打开验收。
- 项目索引和项目当前状态使用临时文件加原子替换，避免中断产生半文件。
- 不把 Provider Key 写入项目索引、画布快照、备份包、缩略图元数据或浏览器日志。
- 本阶段不实现永久删除项目。UI 如需占位，只能显示不可用说明，不能执行资源删除。
- 回滚时恢复旧 `/` 画布入口并继续引用固定 legacy persistence key；新项目数据保留在独立命名空间，不做清理。

## 8. 官方协议依据

- Google AI Studio OpenAI compatibility：<https://ai.google.dev/gemini-api/docs/openai>
- Vertex Express mode overview：<https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/express-mode/overview>
- Vertex Express `generateContent`：<https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/express-mode/rest/v1/publishers.models/generateContent>
- Vertex AI standard quickstart：<https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start/quickstart>

## 9. 完成定义

只有同时满足以下条件才可宣称本阶段完成：

- 主页是真实项目索引，不是静态样板；新旧项目数据可独立重新打开。
- 旧画布数据、项目级备份和工作区写入经真实行为验证未被覆盖。
- 两把现有 Google Key 在 UI 中有明确且不同的连接入口，用户无需猜 Base URL。
- 错配能在上游生成前被拦截，403 能显示具体检查方向，响应中无密钥泄漏。
- Agent 提示词节点可以缩放和双击编辑，且连线、坐标、Agent 身份保持不变。
- 受影响测试、完整门禁、桌面和窄屏浏览器验收均有结果记录。
