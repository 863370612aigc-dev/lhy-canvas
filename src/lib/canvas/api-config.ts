export type ProviderProtocol = "openai-compatible" | "anthropic" | "vertex-express"

export type ApiConfig = {
  textProvider: ProviderProtocol
  textBaseUrl: string
  textApiKey: string
  textModel: string
  textConfigured: boolean
  imageProvider: ProviderProtocol
  baseUrl: string
  apiKey: string
  model: string
  imageConfigured: boolean
  videoProvider: ProviderProtocol
  videoBaseUrl: string
  videoApiKey: string
  videoModel: string
  videoConfigured: boolean
}

export const API_CONFIG_SESSION_KEY = "asui-ai-canvas:api-config"
export const API_CONFIG_CHANGED_EVENT = "asui-ai-canvas:api-config-changed"

export const DEFAULT_API_CONFIG: ApiConfig = {
  textProvider: "openai-compatible",
  textBaseUrl: "",
  textApiKey: "",
  textModel: "gpt-4.1-mini",
  textConfigured: false,
  imageProvider: "openai-compatible",
  baseUrl: "",
  apiKey: "",
  model: "gpt-image-1",
  imageConfigured: false,
  videoProvider: "openai-compatible",
  videoBaseUrl: "",
  videoApiKey: "",
  videoModel: "kling-v2.1",
  videoConfigured: false,
}

let runtimeVerifiedConfig: ApiConfig | null = null

function parseProviderProtocol(value: unknown): ProviderProtocol {
  return value === "vertex-express" || value === "anthropic" ? value : "openai-compatible"
}

export function normalizeImageModelName(value: string) {
  const model = value.trim()
  const starts = Array.from(model.matchAll(/gpt-/gi))
  const repaired =
    starts.length < 2 ? model : model.slice(starts[starts.length - 1].index)

  if (/^(?:openai\/)?gpt-5\.4-image-2(?:-1)?$/i.test(repaired)) {
    return "openai/gpt-5.4-image-2"
  }

  return repaired
}

export function parseApiConfig(value: string | null): ApiConfig {
  if (!value) return DEFAULT_API_CONFIG

  try {
    const parsed = JSON.parse(value) as Partial<ApiConfig>

    return {
      textProvider: parseProviderProtocol(parsed.textProvider),
      textBaseUrl: typeof parsed.textBaseUrl === "string" ? parsed.textBaseUrl : DEFAULT_API_CONFIG.textBaseUrl,
      textApiKey: "",
      textModel: typeof parsed.textModel === "string" ? parsed.textModel : DEFAULT_API_CONFIG.textModel,
      textConfigured: false,
      imageProvider: parseProviderProtocol(parsed.imageProvider),
      baseUrl: typeof parsed.baseUrl === "string" ? parsed.baseUrl : DEFAULT_API_CONFIG.baseUrl,
      apiKey: "",
      model: typeof parsed.model === "string" ? normalizeImageModelName(parsed.model) : DEFAULT_API_CONFIG.model,
      imageConfigured: false,
      videoProvider: parseProviderProtocol(parsed.videoProvider),
      videoBaseUrl: typeof parsed.videoBaseUrl === "string" ? parsed.videoBaseUrl : DEFAULT_API_CONFIG.videoBaseUrl,
      videoApiKey: "",
      videoModel: typeof parsed.videoModel === "string" ? parsed.videoModel : DEFAULT_API_CONFIG.videoModel,
      videoConfigured: false,
    }
  } catch {
    return DEFAULT_API_CONFIG
  }
}

export function readApiConfigFromSession(): ApiConfig {
  if (typeof window === "undefined") return DEFAULT_API_CONFIG

  // Remove credentials saved by older builds. API keys should never survive a browser session.
  window.localStorage.removeItem(API_CONFIG_SESSION_KEY)
  if (runtimeVerifiedConfig) return runtimeVerifiedConfig
  const parsed = parseApiConfig(window.sessionStorage.getItem(API_CONFIG_SESSION_KEY))
  window.sessionStorage.setItem(API_CONFIG_SESSION_KEY, JSON.stringify(parsed))
  return parsed
}

export function saveApiConfigToSession(config: ApiConfig) {
  runtimeVerifiedConfig = {
    ...config,
    textApiKey: "",
    apiKey: "",
    videoApiKey: "",
    model: normalizeImageModelName(config.model),
  }
  const normalizedConfig = {
    ...runtimeVerifiedConfig,
    textConfigured: false,
    imageConfigured: false,
    videoConfigured: false,
  }
  window.localStorage.removeItem(API_CONFIG_SESSION_KEY)
  window.sessionStorage.setItem(API_CONFIG_SESSION_KEY, JSON.stringify(normalizedConfig))
  window.dispatchEvent(new Event(API_CONFIG_CHANGED_EVENT))
}

export function clearApiConfig() {
  runtimeVerifiedConfig = null
  window.localStorage.removeItem(API_CONFIG_SESSION_KEY)
  window.sessionStorage.removeItem(API_CONFIG_SESSION_KEY)
  window.dispatchEvent(new Event(API_CONFIG_CHANGED_EVENT))
}

export function maskApiKey(apiKey: string) {
  if (!apiKey) return "未配置"
  if (apiKey.length <= 8) return "已配置"

  return `${apiKey.slice(0, 4)}••••${apiKey.slice(-4)}`
}
