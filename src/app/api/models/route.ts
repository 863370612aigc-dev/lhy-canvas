import { NextResponse } from "next/server"
import { z } from "zod"

import { VIDEO_MODEL_CATALOG } from "@/lib/canvas/model-catalog"
import { PROVIDER_PROTOCOLS, PROVIDER_SLOTS, resolveProviderConfig, type ProviderSlot } from "@/lib/server/provider-config"
import { validateJsonSameOriginWrite } from "@/lib/server/request-security"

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
  if (protocol === "vertex-express") {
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
    : (protocol === "vertex-express"
      ? vertexExpressSuggestions[slot]
      : protocol === "anthropic"
        ? anthropicSuggestions[slot]
        : openAiSuggestions[slot])
  const models = new Set<string>(suggestions)
  if (config?.model) models.add(config.model)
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
    discovery: protocol === "openai-compatible" && !manualVideoDiscovery ? "remote" : "manual",
    ...(slot === "video" ? { directory: VIDEO_MODEL_CATALOG } : {}),
  })
}
