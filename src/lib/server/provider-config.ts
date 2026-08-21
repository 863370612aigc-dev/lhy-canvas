import { z } from "zod"

export const PROVIDER_SLOTS = ["text", "image", "video"] as const
export type ProviderSlot = (typeof PROVIDER_SLOTS)[number]
export const PROVIDER_PROTOCOLS = ["openai-compatible", "anthropic", "vertex-express"] as const
export type ProviderProtocol = (typeof PROVIDER_PROTOCOLS)[number]

export type ProviderConfig = {
  readonly slot: ProviderSlot
  readonly protocol: ProviderProtocol
  readonly baseUrl: string
  readonly model: string
  readonly secret: string
}
export type ProviderMetadata = Omit<ProviderConfig, "secret"> & { readonly configured: boolean }

const MAX_BASE_URL_LENGTH = 2048
const MAX_MODEL_LENGTH = 512
const MAX_SECRET_LENGTH = 8192
const configStore = new Map<ProviderSlot, ProviderConfig>()
const slotSchema = z.enum(PROVIDER_SLOTS)
const protocolSchema = z.enum(PROVIDER_PROTOCOLS)
export const providerConfigInputSchema = z.object({
  slot: slotSchema,
  protocol: protocolSchema,
  baseUrl: z.string().trim().min(1).max(MAX_BASE_URL_LENGTH),
  model: z.string().trim().min(1).max(MAX_MODEL_LENGTH),
  secret: z.string().max(MAX_SECRET_LENGTH),
}).strict()
export type ProviderConfigInput = z.infer<typeof providerConfigInputSchema>

function envKey(slot: ProviderSlot, suffix: string): string { return `LHY_PROVIDER_${slot.toUpperCase()}_${suffix}` }

function validateBaseUrl(protocol: ProviderProtocol, value: string): string {
  const url = new URL(value.trim())
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Base URL 不正确")
  if (url.username || url.password || url.hash || url.search) throw new Error("Base URL 不正确")
  const host = url.hostname.toLowerCase()
  const loopback = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]"
  if (url.protocol === "http:" && !loopback) throw new Error("远程 Provider 必须使用 HTTPS")
  if (protocol === "vertex-express") {
    if (url.protocol !== "https:" || (host !== "aiplatform.googleapis.com" && !/^[a-z0-9-]+-aiplatform\.googleapis\.com$/.test(host))) throw new Error("Vertex Base URL 不正确")
  }
  return url.toString().replace(/\/$/, "")
}

function validateProviderModel(slot: ProviderSlot, protocol: ProviderProtocol, value: string): string {
  const model = value.trim()
  if (protocol === "vertex-express") {
    const valid = slot === "video"
      ? /^veo-/i.test(model)
      : slot === "image"
        ? /^(?:gemini-.*image|imagen-)/i.test(model)
        : /^gemini-/i.test(model)
    if (!valid) throw new Error(slot === "video" ? "Vertex 视频生成请使用 Veo 模型" : "Vertex 推理和生图请使用对应的 Gemini 模型")
  }
  if (protocol === "anthropic" && (slot !== "text" || !/^claude-/i.test(model))) {
    throw new Error("Anthropic 协议仅用于 Claude 文本模型")
  }
  return model
}

function readEnvironment(slot: ProviderSlot): ProviderConfig | null {
  const protocol = process.env[envKey(slot, "PROTOCOL")]
  const baseUrl = process.env[envKey(slot, "BASE_URL")]
  const model = process.env[envKey(slot, "MODEL")]
  const secret = (process.env[envKey(slot, "SECRET")] ?? "").trim()
  if (!protocol || !baseUrl || !model) return null
  const parsedProtocol = protocolSchema.safeParse(protocol)
  if (!parsedProtocol.success) return null
  try { return { slot, protocol: parsedProtocol.data, baseUrl: validateBaseUrl(parsedProtocol.data, baseUrl), model: validateProviderModel(slot, parsedProtocol.data, model), secret } } catch { return null }
}

export function setProviderConfig(slot: ProviderSlot, input: Omit<ProviderConfigInput, "slot">): ProviderMetadata {
  const baseUrl = validateBaseUrl(input.protocol, input.baseUrl)
  const existing = resolveProviderConfig(slot)
  const canReuseSecret = Boolean(
    existing &&
    existing.protocol === input.protocol &&
    existing.baseUrl === baseUrl
  )
  const config: ProviderConfig = {
    slot,
    protocol: input.protocol,
    baseUrl,
    model: validateProviderModel(slot, input.protocol, input.model),
    secret: input.secret.trim() || (canReuseSecret ? existing?.secret : "") || "",
  }
  configStore.set(slot, config)
  return toMetadata(config)
}
export function resolveProviderConfig(slot: ProviderSlot): ProviderConfig | null { return configStore.get(slot) ?? readEnvironment(slot) }
export function getProviderMetadata(slot: ProviderSlot): ProviderMetadata {
  const config = resolveProviderConfig(slot)
  return config ? toMetadata(config) : { slot, protocol: "openai-compatible", baseUrl: "", model: "", configured: false }
}
export function clearProviderConfig(slot?: ProviderSlot): void { if (slot) configStore.delete(slot); else configStore.clear() }
function toMetadata(config: ProviderConfig): ProviderMetadata {
  return {
    slot: config.slot,
    protocol: config.protocol,
    baseUrl: config.baseUrl,
    model: config.model,
    configured: Boolean(config.secret),
  }
}
