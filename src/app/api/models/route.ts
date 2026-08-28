import { NextResponse } from "next/server"
import { z } from "zod"

import { VIDEO_MODEL_CATALOG } from "@/lib/canvas/model-catalog"
import {
  PROVIDER_PROTOCOLS,
  PROVIDER_SLOTS,
  resolveProviderConfig,
  type ProviderConfig,
  type ProviderSlot,
} from "@/lib/server/provider-config"
import { validateJsonSameOriginWrite } from "@/lib/server/request-security"
import { providerUpstreamErrorMessage } from "@/lib/server/provider-upstream-error"

const REQUEST_TIMEOUT_MS = 15_000
const openAiSuggestions: Record<ProviderSlot, readonly string[]> = {
  text: ["gpt-4o-mini", "Qwen/Qwen3-8B"],
  image: ["gpt-image-1"],
  video: [],
}
const vertexExpressSuggestions: Record<ProviderSlot, readonly string[]> = {
  text: ["gemini-3.5-flash", "gemini-2.5-flash", "gemini-2.5-flash-image"],
  image: ["gemini-3.1-flash-image", "gemini-3.1-flash-lite-image", "gemini-3-pro-image", "gemini-2.5-flash-image"],
  video: ["veo-3.1-generate-001", "veo-3.1-fast-generate-001", "veo-3.1-lite-generate-001"],
}
const anthropicSuggestions: Record<ProviderSlot, readonly string[]> = {
  text: ["claude-opus-4-8", "claude-sonnet-4-6", "claude-haiku-4-5-20251001"],
  image: [],
  video: [],
}
const requestSchema = z.object({ slot: z.enum(PROVIDER_SLOTS), protocol: z.enum(PROVIDER_PROTOCOLS) }).strict()

function videoSuggestionsForConnection(protocol: string, baseUrl: string): readonly string[] {
  if (protocol === "vertex-express" || protocol === "vertex-project") {
    return VIDEO_MODEL_CATALOG.find((entry) => entry.providerId === "google-vertex")?.models ?? []
  }

  const normalizedBaseUrl = baseUrl.toLowerCase()
  const providerId = normalizedBaseUrl.includes("ark.cn") || normalizedBaseUrl.includes("volces.com")
    ? "volcengine-ark"
      : normalizedBaseUrl.includes("minimaxi") || normalizedBaseUrl.includes("minimax.io")
      ? "minimax"
      : normalizedBaseUrl.includes("dashscope") || normalizedBaseUrl.includes("aliyuncs.com")
        ? "dashscope-wan"
        : normalizedBaseUrl.includes("kling")
          ? "kling"
          : null

  return providerId
    ? VIDEO_MODEL_CATALOG.find((entry) => entry.providerId === providerId)?.models ?? []
    : []
}

function requiresManualVideoDiscovery(baseUrl: string): boolean {
  return /minimaxi|minimax\.io|dashscope|aliyuncs|kling/i.test(baseUrl)
}
function modelIdsFromPayload(payload: unknown): string[] {
  if (!payload || typeof payload !== "object" || !("data" in payload) || !Array.isArray(payload.data)) return []
  return [...new Set(payload.data.flatMap((item: unknown) => {
    if (!item || typeof item !== "object" || !("id" in item) || typeof item.id !== "string") return []
    const id = item.id.trim()
    return id && id.length <= 512 ? [id] : []
  }))].sort((a, b) => a.localeCompare(b))
}

async function verifyVertexConnection(
  config: ProviderConfig,
  slot: ProviderSlot,
  configuredModel: string,
): Promise<{ readonly ok: true } | { readonly error: string }> {
  if (config.protocol !== "vertex-project" && config.protocol !== "vertex-express") {
    return { error: "Google Vertex 连接验证失败：连接类型不匹配" }
  }
  if (!config.secret) return { error: "Google Vertex 连接验证失败：当前连接没有保存 API Key" }
  const probeModel = slot === "text" && /^gemini-(?!.*(?:image|embedding|live|audio|tts))/i.test(configuredModel)
    ? configuredModel
    : "gemini-2.5-flash"

  try {
    const path = config.protocol === "vertex-project"
      ? `/v1/projects/${encodeURIComponent(config.projectId ?? "")}/locations/${encodeURIComponent(config.location ?? "")}/publishers/google/models/${encodeURIComponent(probeModel)}:countTokens`
      : `/v1beta1/publishers/google/models/${encodeURIComponent(probeModel)}:countTokens`
    const target = new URL(path, config.baseUrl)
    const upstream = await fetch(target.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": config.secret },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "连接测试" }] }] }),
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!upstream.ok) {
      return { error: await providerUpstreamErrorMessage(upstream, "Google Vertex 连接验证") }
    }
    return { ok: true }
  } catch {
    return { error: "无法连接 Google Vertex，请检查网络后重试" }
  }
}

export async function POST(request: Request): Promise<Response> {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected
  let raw: unknown
  try { raw = await request.json() } catch { return NextResponse.json({ error: "请求格式不正确" }, { status: 400 }) }
  const parsed = requestSchema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: "slot 或 protocol 不正确" }, { status: 400 })
  const { slot, protocol } = parsed.data
  const config = resolveProviderConfig(slot)
  const manualVideoDiscovery = slot === "video" && requiresManualVideoDiscovery(config?.baseUrl ?? "")
  const connectionSuggestions = slot === "video"
    ? videoSuggestionsForConnection(protocol, config?.baseUrl ?? "")
    : []
  const suggestions = connectionSuggestions.length > 0
    ? connectionSuggestions
    : (protocol === "vertex-express" || protocol === "vertex-project"
      ? vertexExpressSuggestions[slot]
      : protocol === "anthropic"
        ? anthropicSuggestions[slot]
        : openAiSuggestions[slot])
  const models = new Set<string>(suggestions)
  if (config?.model) models.add(config.model)
  let vertexDiscovery: "verified" | "fallback" | null = null
  if (
    config &&
    (config.protocol === "vertex-express" || config.protocol === "vertex-project") &&
    config.protocol === protocol
  ) {
    const verified = await verifyVertexConnection(config, slot, config.model)
    if ("error" in verified) {
      return NextResponse.json({ error: verified.error }, { status: 502 })
    }
    vertexDiscovery = "verified"
  } else if (protocol === "vertex-express" || protocol === "vertex-project") {
    vertexDiscovery = "fallback"
  }
  if (config && config.protocol === protocol && protocol === "openai-compatible" && !manualVideoDiscovery) {
    const targetUrl = `${config.baseUrl.replace(/\/$/, "")}/models`
    let upstream: Response
    try { upstream = await fetch(targetUrl, { headers: { Accept: "application/json", ...(config.secret ? { Authorization: `Bearer ${config.secret}` } : {}) }, cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }) }
    catch { return NextResponse.json({ error: "无法连接模型服务，请检查地址和网络" }, { status: 502 }) }
    if (!upstream.ok) return NextResponse.json({ error: "模型服务请求失败" }, { status: 502 })
    modelIdsFromPayload(await upstream.json().catch(() => null)).forEach((model) => models.add(model))
  }
  return NextResponse.json({
    models: [...models].sort((a, b) => a.localeCompare(b)),
    discovery: vertexDiscovery ?? (protocol === "openai-compatible" && !manualVideoDiscovery ? "remote" : "manual"),
    ...(slot === "video" ? { directory: VIDEO_MODEL_CATALOG } : {}),
  })
}
