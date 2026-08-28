import type { ProviderProtocol } from "./api-config"

export type ProviderPresetSlot = "text" | "image" | "video"

export type ProviderPreset = Readonly<{
  id: string
  label: string
  description: string
  protocol: ProviderProtocol
  baseUrl: string
  model: string
  projectId?: string
  location?: string
}>

const common = {
  "google-vertex-project": { label: "Google Vertex（项目 API Key）", description: "项目 ID + Location · x-goog-api-key", protocol: "vertex-project", baseUrl: "https://aiplatform.googleapis.com", projectId: "", location: "global" },
  "google-vertex-express": { label: "Google Vertex Express", description: "仅限 Vertex Express Key", protocol: "vertex-express", baseUrl: "https://aiplatform.googleapis.com" },
  "google-ai-studio": { label: "Google AI Studio / Gemini API", description: "Gemini API Key · OpenAI 兼容接口", protocol: "openai-compatible", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" },
  openrouter: { label: "OpenAI / OpenRouter", description: "OpenAI 兼容协议", protocol: "openai-compatible", baseUrl: "https://openrouter.ai/api/v1" },
  deepseek: { label: "DeepSeek", description: "OpenAI 兼容协议", protocol: "openai-compatible", baseUrl: "https://api.deepseek.com/v1" },
  anthropic: { label: "Anthropic Claude", description: "Messages API", protocol: "anthropic", baseUrl: "https://api.anthropic.com" },
  volcengine: { label: "火山引擎 Ark", description: "豆包 / Seedream / Seedance", protocol: "openai-compatible", baseUrl: "https://ark.cn-beijing.volces.com/api/v3" },
  minimax: { label: "MiniMax Hailuo", description: "需单独连接；官方视频适配器已接入", protocol: "openai-compatible", baseUrl: "https://api.minimax.io/v1" },
  "dashscope-wan": { label: "阿里 Wan / DashScope", description: "需单独连接；官方 Wan 2.7 适配器已接入", protocol: "openai-compatible", baseUrl: "https://dashscope.aliyuncs.com/api/v1" },
  kling: { label: "Kling", description: "需单独连接；官方协议未确认，不可用", protocol: "openai-compatible", baseUrl: "" },
  custom: { label: "自定义接口", description: "手动输入 Base URL 和模型", protocol: "openai-compatible", baseUrl: "" },
} as const satisfies Record<string, Omit<ProviderPreset, "id" | "model">>

const models: Record<ProviderPresetSlot, Record<keyof typeof common, string>> = {
  text: {
    "google-vertex-project": "gemini-2.5-flash",
    "google-vertex-express": "gemini-3.5-flash",
    "google-ai-studio": "gemini-3.7-flash",
    openrouter: "gpt-4.1-mini",
    deepseek: "deepseek-chat",
    anthropic: "claude-sonnet-4-6",
    volcengine: "",
    minimax: "",
    "dashscope-wan": "",
    kling: "",
    custom: "",
  },
  image: {
    "google-vertex-project": "gemini-2.5-flash-image",
    "google-vertex-express": "gemini-3.1-flash-image",
    "google-ai-studio": "gemini-2.5-flash-image",
    openrouter: "gpt-image-1",
    deepseek: "",
    anthropic: "",
    volcengine: "",
    minimax: "",
    "dashscope-wan": "",
    kling: "",
    custom: "",
  },
  video: {
    "google-vertex-project": "veo-3.1-generate-001",
    "google-vertex-express": "veo-3.1-generate-001",
    "google-ai-studio": "veo-3.1-generate-preview",
    openrouter: "",
    deepseek: "",
    anthropic: "",
    volcengine: "seedance-2.5",
    minimax: "MiniMax-Hailuo-2.3",
    "dashscope-wan": "wan2.7-t2v-2026-06-12",
    kling: "",
    custom: "",
  },
}

const allowedIds: Record<ProviderPresetSlot, readonly (keyof typeof common)[]> = {
  text: ["google-vertex-project", "google-vertex-express", "google-ai-studio", "openrouter", "deepseek", "anthropic", "volcengine", "custom"],
  image: ["google-vertex-project", "google-vertex-express", "google-ai-studio", "openrouter", "volcengine", "custom"],
  video: ["google-vertex-express", "google-ai-studio", "volcengine", "minimax", "dashscope-wan", "kling", "custom"],
}

export function getProviderPresetsForSlot(slot: ProviderPresetSlot): readonly ProviderPreset[] {
  return allowedIds[slot].map((id) => ({ id, ...common[id], model: models[slot][id] }))
}

export function findProviderPresetId(slot: ProviderPresetSlot, protocol: ProviderProtocol, baseUrl: string): string {
  const normalizedBaseUrl = baseUrl.trim().replace(/\/$/, "")
  return getProviderPresetsForSlot(slot).find((preset) => preset.protocol === protocol && preset.baseUrl === normalizedBaseUrl)?.id ?? "custom"
}
