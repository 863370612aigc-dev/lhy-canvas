# 模型连接工作台设计

**日期：** 2026-08-27  
**状态：** 用户已批准  
**范围：** 将现有“每类模型只能保存一组 API”的弹窗改成可管理多组 URL、Key 和模型的本机连接工作台。

## 目标

1. 文本、图片、视频各自可以保存任意多组服务商连接，不再互相覆盖。
2. 每类模型明确指定一个“当前连接”，生成路由继续只读取当前连接，避免把一个服务商的 Key 发给另一个服务商。
3. Google AI Studio 使用官方 OpenAI 兼容地址 `https://generativelanguage.googleapis.com/v1beta/openai`，不再把根地址误拼成 `/images/generations`。
4. API Key 只在本机服务端出现；Windows 上使用当前 Windows 用户绑定的 DPAPI 主密钥加密后落盘，浏览器只能读取 `configured: true/false`。
5. 保留现有 `/api/provider-config` 行为，供旧调用和环境变量配置继续工作；新的 UI 使用 `/api/provider-connections`。

## 数据模型

每条连接只属于一个用途槽位，避免一个连接同时维护三个不同的默认模型：

```ts
type ProviderConnection = {
  id: string
  name: string
  slot: "text" | "image" | "video"
  protocol: "openai-compatible" | "anthropic" | "vertex-express"
  baseUrl: string
  model: string
  secret: string
  createdAt: string
  updatedAt: string
}

type ProviderRegistry = {
  version: 1
  connections: ProviderConnection[]
  activeBySlot: Partial<Record<ProviderSlot, string>>
}
```

一个 Google Key 如果同时用于文本和图片，可以分别建立“Google 文本”和“Google 图片”两条连接。这样节点默认模型、模型目录和生成适配器边界保持清楚。

## 本机加密存储

- 注册表文件：`<LHY Canvas 用户数据目录>/data/provider-connections.v1.enc.json`
- 主密钥文件：`<LHY Canvas 用户数据目录>/data/provider-vault-key.dpapi`
- 第一次保存时生成 32 字节随机主密钥。
- Windows 使用 `ProtectedData.Protect(..., CurrentUser)` 保护主密钥；连接注册表使用 AES-256-GCM 整体加密。
- PowerShell 子进程只通过 stdin 接收主密钥，不接收 API Key；API Key 始终在 Node 进程内完成 AES 加解密。
- 非 Windows 或 DPAPI 不可用时拒绝持久化，不静默降级为明文。
- 测试环境使用显式注入的测试主密钥和临时路径，不读取真实用户数据。

## 服务端接口

`GET /api/provider-connections`

- 返回连接公开元数据和 `activeBySlot`。
- 不返回 Key、密文、主密钥路径或错误堆栈。

`POST /api/provider-connections`

- 新建或更新一条连接。
- `id` 为空时新建；更新时空 Key 表示保留原 Key。
- 默认将新连接设为对应槽位的当前连接。

`PATCH /api/provider-connections`

- 请求体 `{ slot, connectionId }`。
- 只允许激活同一槽位且已存在的连接。

`DELETE /api/provider-connections?id=...`

- 删除指定连接。
- 如果删除当前连接，同槽位剩余连接按更新时间选一个成为当前连接；没有剩余连接则清空当前连接。

生成路由继续调用 `resolveProviderConfig(slot)`，其返回值改为：当前持久连接 > 旧内存连接 > 环境变量。

## 工作台界面

沿用现有深色、酸绿色强调色和细边框，不引入新的视觉语言。

```text
┌ API 配置 ──────────────────────────────────────────┐
│ Agent 推理   图片生成   视频生成                    │
├───────────────┬─────────────────────────────────────┤
│ 图片连接  3   │ Google AI Studio 图片      当前    │
│ ● Google AI   │ 服务商预设  [Google AI Studio  ▾] │
│   Vertex      │ 连接名称    [Google AI Studio 图片]│
│   OpenRouter  │ Base URL    [..../v1beta/openai]   │
│ + 新建连接    │ API Key     [•••••• 已安全保存]    │
│               │ 默认模型    [gemini-3.1-... ] 拉取 │
│               │ [删除连接]          [保存并启用]   │
└───────────────┴─────────────────────────────────────┘
```

- 左栏是当前槽位的连接列表；当前连接使用绿色状态点和“当前”标记。
- “新建连接”进入空草稿，预设选择真正填充 URL 和模型，不再把“不匹配预设”伪装成一个可点击操作。
- 右栏保留模型拉取和模型目录，但目录绑定到正在编辑的连接 URL。
- 保存后立即成为当前连接；切换现有连接只改变当前连接，不覆盖内容。
- 删除必须使用明确按钮；不把“清除服务端配置”与保存按钮混在同一行。
- 桌面采用双栏；宽度不足时变为上方横向连接条 + 下方表单。

## Google AI Studio 行为

- 新增 `Google AI Studio / Gemini API` 预设。
- 图片默认模型：`gemini-3.1-flash-image`。
- Base URL：`https://generativelanguage.googleapis.com/v1beta/openai`。
- 认证：OpenAI 兼容接口使用 `Authorization: Bearer <Gemini API Key>`。
- 模型拉取：`GET .../models`，沿用当前 OpenAI 兼容目录解析。
- 如果用户输入 `https://generativelanguage.googleapis.com`，保存前规范化为上述兼容 Base URL，并在界面提示已自动补全。

## 兼容与迁移

- 旧的内存配置在首次打开工作台时显示为“当前临时连接”；用户保存后成为持久连接。
- `LHY_PROVIDER_*` 环境变量继续作为只读回退，不复制 Key 到注册表。
- `DEFAULT_API_CONFIG.model` 不再使用跨服务商的 `gpt-image-1`；未选择连接时模型字段为空，由预设决定默认模型。
- 现有画布节点保存的模型 ID 不修改；生成时仍由节点模型优先、当前连接默认模型兜底。

## 错误处理与安全边界

- 无法解密时显示“本机密钥库不可用”，不删除现有密文，不创建明文副本。
- URL、协议或模型不匹配时在保存前给出具体字段错误。
- 更新连接且 Key 留空时，仅在协议和规范化 Base URL 未改变时复用旧 Key。
- 切换 URL 或协议后必须重新输入 Key，防止旧 Key 被发送到新主机。
- 所有写接口继续执行同源与 JSON 校验。

## 验收标准

1. 可以连续保存至少两条图片连接，切换当前连接后 `resolveProviderConfig("image")` 返回对应 URL、模型和 Key。
2. 重启服务后连接列表和当前连接仍在，文件中不存在 Key 明文。
3. Google AI Studio 预设不会出现 `gpt-image-1`，根地址会规范化为 `/v1beta/openai`。
4. 选择“自定义接口”会进入可编辑的新连接草稿，不再无响应。
5. 旧 `/api/provider-config`、图片/文本/视频生成测试不回归。
6. 桌面和窄屏均能看见连接列表、表单主操作和错误信息。

