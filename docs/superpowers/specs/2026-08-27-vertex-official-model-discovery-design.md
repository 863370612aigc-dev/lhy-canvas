# Vertex 官方模型实时发现设计

## 目标

当用户在 API 配置中点击“拉取模型”时，由本机服务端使用已保存的 Vertex Express API Key 调用 Google 官方 Publisher Model 目录，实时返回当前可用的文本、图片或视频模型；浏览器不接触 Key。

## 设计

- Vertex Express 使用 `GET /v1beta1/publishers/google/models`，关闭缓存并处理分页。
- 仅接收 `publishers/google/models/*`，按 Gemini、Gemini Image/Imagen、Veo 分类到文本、图片、视频。
- 官方目录结果标记为可信，直接进入对应模型下拉列表。
- 官方请求失败、超时或返回空目录时，回退现有静态安全目录，并在响应中标记为 fallback。
- 保留当前配置模型，避免目录更新导致正在使用的模型消失。
- 不接收浏览器传入的 API Key，不记录、回显或返回服务端 Key。

## 验收

- 官方目录分页模型能按 slot 合并并自动确认。
- 请求包含服务端 `x-goog-api-key`、`cache: no-store` 和超时。
- 官方请求失败仍返回静态目录。
- OpenAI-compatible、Anthropic 与手工视频目录行为不回归。

