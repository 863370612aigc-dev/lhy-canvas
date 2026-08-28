import { randomUUID } from "node:crypto"
import { dirname, join } from "node:path"

import { z } from "zod"

import { resolveUserDataRoot } from "@/lib/canvas/user-data-root"
import { loadProviderVault, saveProviderVault } from "./provider-vault"

export const PROVIDER_SLOTS = ["text", "image", "video"] as const
export type ProviderSlot = (typeof PROVIDER_SLOTS)[number]
export const PROVIDER_PROTOCOLS = ["openai-compatible", "anthropic", "vertex-project", "vertex-express"] as const
export type ProviderProtocol = (typeof PROVIDER_PROTOCOLS)[number]

export type ProviderConfig = {
  readonly slot: ProviderSlot
  readonly protocol: ProviderProtocol
  readonly baseUrl: string
  readonly model: string
  readonly secret: string
  readonly projectId?: string
  readonly location?: string
}
export type ProviderMetadata = Omit<ProviderConfig, "secret"> & { readonly configured: boolean }

export type ProviderConnection = ProviderConfig & {
  readonly id: string
  readonly name: string
  readonly createdAt: string
  readonly updatedAt: string
}
export type ProviderConnectionMetadata = Omit<ProviderConnection, "secret"> & { readonly configured: boolean }
export type ProviderConnectionRegistryMetadata = {
  readonly connections: readonly ProviderConnectionMetadata[]
  readonly activeBySlot: Readonly<Partial<Record<ProviderSlot, string>>>
}

type ProviderRegistry = {
  readonly version: 1
  readonly connections: ProviderConnection[]
  readonly activeBySlot: Partial<Record<ProviderSlot, string>>
}

const MAX_BASE_URL_LENGTH = 2048
const MAX_MODEL_LENGTH = 512
const MAX_SECRET_LENGTH = 8192
const MAX_CONNECTION_NAME_LENGTH = 80
const configStore = new Map<ProviderSlot, ProviderConfig>()
const slotSchema = z.enum(PROVIDER_SLOTS)
const protocolSchema = z.enum(PROVIDER_PROTOCOLS)
const providerConfigFields = {
  slot: slotSchema,
  protocol: protocolSchema,
  baseUrl: z.string().trim().min(1).max(MAX_BASE_URL_LENGTH),
  model: z.string().trim().min(1).max(MAX_MODEL_LENGTH),
  secret: z.string().max(MAX_SECRET_LENGTH),
  projectId: z.string().trim().max(128).optional(),
  location: z.string().trim().max(128).optional(),
} as const

function validateVertexProjectInput(input: { protocol: ProviderProtocol; projectId?: string; location?: string }, context: z.RefinementCtx) {
  if (input.protocol !== "vertex-project") return
  if (!input.projectId || !/^[a-z][a-z0-9-]{4,62}$/.test(input.projectId)) {
    context.addIssue({ code: "custom", path: ["projectId"], message: "Vertex Project ID 不正确" })
  }
  if (!input.location || !/^[a-z0-9-]{2,63}$/.test(input.location)) {
    context.addIssue({ code: "custom", path: ["location"], message: "Vertex Location 不正确" })
  }
}

export const providerConfigInputSchema = z.object(providerConfigFields).strict().superRefine(validateVertexProjectInput)
export type ProviderConfigInput = z.infer<typeof providerConfigInputSchema>

export const providerConnectionInputSchema = z.object({
  ...providerConfigFields,
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(MAX_CONNECTION_NAME_LENGTH),
}).strict().superRefine(validateVertexProjectInput)
export type ProviderConnectionInput = z.infer<typeof providerConnectionInputSchema>

export const providerConnectionActivationSchema = z.object({
  slot: slotSchema,
  connectionId: z.string().uuid(),
}).strict()

let registryCache: ProviderRegistry | null = null
let registryCachePath = ""

function emptyRegistry(): ProviderRegistry {
  return { version: 1, connections: [], activeBySlot: {} }
}

function envKey(slot: ProviderSlot, suffix: string): string {
  return `LHY_PROVIDER_${slot.toUpperCase()}_${suffix}`
}

function validateBaseUrl(protocol: ProviderProtocol, value: string): string {
  const url = new URL(value.trim())
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Base URL 不正确")
  if (url.username || url.password || url.hash || url.search) throw new Error("Base URL 不正确")
  const host = url.hostname.toLowerCase()
  const loopback = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]"
  if (url.protocol === "http:" && !loopback) throw new Error("远程 Provider 必须使用 HTTPS")
  if (protocol === "vertex-express" || protocol === "vertex-project") {
    if (
      url.protocol !== "https:" ||
      (host !== "aiplatform.googleapis.com" && !/^[a-z0-9-]+-aiplatform\.googleapis\.com$/.test(host))
    ) throw new Error("Vertex Base URL 不正确")
  }
  if (protocol === "openai-compatible" && host === "generativelanguage.googleapis.com") {
    const path = url.pathname.replace(/\/+$/, "")
    if (path === "" || path === "/v1beta" || path === "/v1beta/openai") {
      return `${url.origin}/v1beta/openai`
    }
  }
  return url.toString().replace(/\/$/, "")
}

function validateProviderModel(slot: ProviderSlot, protocol: ProviderProtocol, value: string): string {
  const model = value.trim()
  if (protocol === "vertex-express" || protocol === "vertex-project") {
    const valid = slot === "video"
      ? /^veo-/i.test(model)
      : slot === "image"
        ? /^(?:gemini-.*image|imagen-)/i.test(model)
        : /^gemini-/i.test(model)
    if (!valid) {
      throw new Error(slot === "video" ? "Vertex 视频生成请使用 Veo 模型" : "Vertex 推理和生图请使用对应的 Gemini 模型")
    }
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
  try {
    return {
      slot,
      protocol: parsedProtocol.data,
      baseUrl: validateBaseUrl(parsedProtocol.data, baseUrl),
      model: validateProviderModel(slot, parsedProtocol.data, model),
      secret,
      ...(parsedProtocol.data === "vertex-project" ? {
        projectId: process.env[envKey(slot, "PROJECT_ID")]?.trim(),
        location: process.env[envKey(slot, "LOCATION")]?.trim() || "global",
      } : {}),
    }
  } catch {
    return null
  }
}

function registryPaths() {
  const configuredVault = process.env.LHY_PROVIDER_CONNECTIONS_PATH?.trim()
  const vaultPath = configuredVault || join(resolveUserDataRoot(), "data", "provider-connections.v1.enc.json")
  const keyPath = process.env.LHY_PROVIDER_VAULT_KEY_PATH?.trim() || join(dirname(vaultPath), "provider-vault-key.dpapi")
  return { vaultPath, keyPath }
}

function shouldPersistRegistry() {
  return process.env.NODE_ENV !== "test" || Boolean(process.env.LHY_PROVIDER_CONNECTIONS_PATH?.trim())
}

function loadRegistry(): ProviderRegistry {
  const paths = registryPaths()
  if (registryCache && registryCachePath === paths.vaultPath) return registryCache
  registryCachePath = paths.vaultPath
  if (!shouldPersistRegistry()) {
    registryCache = emptyRegistry()
    return registryCache
  }
  const loaded = loadProviderVault<ProviderRegistry>(paths)
  registryCache = loaded?.version === 1 && Array.isArray(loaded.connections) && loaded.activeBySlot
    ? loaded
    : emptyRegistry()
  return registryCache
}

function persistRegistry(registry: ProviderRegistry) {
  registryCache = registry
  if (shouldPersistRegistry()) saveProviderVault(registryPaths(), registry)
}

function toMetadata(config: ProviderConfig): ProviderMetadata {
  return {
    slot: config.slot,
    protocol: config.protocol,
    baseUrl: config.baseUrl,
    model: config.model,
    configured: Boolean(config.secret),
    ...(config.projectId ? { projectId: config.projectId } : {}),
    ...(config.location ? { location: config.location } : {}),
  }
}

function toConnectionMetadata(connection: ProviderConnection): ProviderConnectionMetadata {
  const { secret, ...metadata } = connection
  void secret
  return { ...metadata, configured: Boolean(connection.secret) }
}

function activeConnection(slot: ProviderSlot): ProviderConnection | null {
  const registry = loadRegistry()
  const id = registry.activeBySlot[slot]
  if (!id) return null
  return registry.connections.find((connection) => connection.id === id && connection.slot === slot) ?? null
}

export function setProviderConfig(slot: ProviderSlot, input: Omit<ProviderConfigInput, "slot">): ProviderMetadata {
  const parsed = providerConfigInputSchema.parse({ ...input, slot })
  const baseUrl = validateBaseUrl(parsed.protocol, parsed.baseUrl)
  const existing = configStore.get(slot)
  const canReuseSecret = Boolean(existing && existing.protocol === parsed.protocol && existing.baseUrl === baseUrl && existing.projectId === parsed.projectId && existing.location === parsed.location)
  const config: ProviderConfig = {
    slot,
    protocol: parsed.protocol,
    baseUrl,
    model: validateProviderModel(slot, parsed.protocol, parsed.model),
    secret: parsed.secret.trim() || (canReuseSecret ? existing?.secret : "") || "",
    ...(parsed.projectId ? { projectId: parsed.projectId } : {}),
    ...(parsed.location ? { location: parsed.location } : {}),
  }
  configStore.set(slot, config)
  return toMetadata(config)
}

export function upsertProviderConnection(input: ProviderConnectionInput): ProviderConnectionMetadata {
  const parsed = providerConnectionInputSchema.parse(input)
  const registry = loadRegistry()
  const existing = parsed.id ? registry.connections.find((connection) => connection.id === parsed.id) : undefined
  if (parsed.id && !existing) throw new Error("模型连接不存在")
  if (existing && existing.slot !== parsed.slot) throw new Error("不能修改模型连接的用途")

  const baseUrl = validateBaseUrl(parsed.protocol, parsed.baseUrl)
  const canReuseSecret = Boolean(existing && existing.protocol === parsed.protocol && existing.baseUrl === baseUrl && existing.projectId === parsed.projectId && existing.location === parsed.location)
  const now = new Date().toISOString()
  const connection: ProviderConnection = {
    id: existing?.id ?? randomUUID(),
    name: parsed.name,
    slot: parsed.slot,
    protocol: parsed.protocol,
    baseUrl,
    model: validateProviderModel(parsed.slot, parsed.protocol, parsed.model),
    secret: parsed.secret.trim() || (canReuseSecret ? existing?.secret : "") || "",
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    ...(parsed.projectId ? { projectId: parsed.projectId } : {}),
    ...(parsed.location ? { location: parsed.location } : {}),
  }
  const connections = existing
    ? registry.connections.map((item) => item.id === connection.id ? connection : item)
    : [...registry.connections, connection]
  persistRegistry({
    version: 1,
    connections,
    activeBySlot: { ...registry.activeBySlot, [connection.slot]: connection.id },
  })
  return toConnectionMetadata(connection)
}

export function activateProviderConnection(slot: ProviderSlot, connectionId: string): ProviderConnectionMetadata {
  const registry = loadRegistry()
  const connection = registry.connections.find((item) => item.id === connectionId)
  if (!connection || connection.slot !== slot) throw new Error("模型连接不存在或用途不匹配")
  persistRegistry({ ...registry, activeBySlot: { ...registry.activeBySlot, [slot]: connectionId } })
  return toConnectionMetadata(connection)
}

export function deleteProviderConnection(connectionId: string): ProviderConnectionRegistryMetadata {
  const registry = loadRegistry()
  const target = registry.connections.find((connection) => connection.id === connectionId)
  if (!target) throw new Error("模型连接不存在")
  const connections = registry.connections.filter((connection) => connection.id !== connectionId)
  const activeBySlot = { ...registry.activeBySlot }
  if (activeBySlot[target.slot] === connectionId) {
    const replacement = [...connections]
      .filter((connection) => connection.slot === target.slot)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    if (replacement) activeBySlot[target.slot] = replacement.id
    else delete activeBySlot[target.slot]
  }
  persistRegistry({ version: 1, connections, activeBySlot })
  return listProviderConnections()
}

export function listProviderConnections(): ProviderConnectionRegistryMetadata {
  const registry = loadRegistry()
  return {
    connections: registry.connections.map(toConnectionMetadata),
    activeBySlot: { ...registry.activeBySlot },
  }
}

export function resolveProviderConfig(slot: ProviderSlot): ProviderConfig | null {
  const connection = activeConnection(slot)
  if (connection) {
    return {
      slot: connection.slot,
      protocol: connection.protocol,
      baseUrl: connection.baseUrl,
      model: connection.model,
      secret: connection.secret,
      ...(connection.projectId ? { projectId: connection.projectId } : {}),
      ...(connection.location ? { location: connection.location } : {}),
    }
  }
  return configStore.get(slot) ?? readEnvironment(slot)
}

export function resolveProviderConnectionConfig(connectionId: string): ProviderConfig | null {
  const connection = loadRegistry().connections.find((item) => item.id === connectionId)
  if (!connection) return null
  return {
    slot: connection.slot,
    protocol: connection.protocol,
    baseUrl: connection.baseUrl,
    model: connection.model,
    secret: connection.secret,
    ...(connection.projectId ? { projectId: connection.projectId } : {}),
    ...(connection.location ? { location: connection.location } : {}),
  }
}

export function getProviderMetadata(slot: ProviderSlot): ProviderMetadata {
  const config = resolveProviderConfig(slot)
  return config ? toMetadata(config) : { slot, protocol: "openai-compatible", baseUrl: "", model: "", configured: false }
}

export function clearProviderConfig(slot?: ProviderSlot): void {
  if (slot) configStore.delete(slot)
  else configStore.clear()
}

export function resetProviderConnectionsForTests(): void {
  if (process.env.NODE_ENV !== "test") throw new Error("仅测试环境可重置模型连接缓存")
  registryCache = null
  registryCachePath = ""
}
