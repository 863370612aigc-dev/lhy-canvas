import {
  createAnthropicEndpoint,
  createEndpoint,
  createVertexEndpoint,
  createVertexProjectEndpoint,
  responseText,
  type ChatCompletionPayload,
} from "@/lib/canvas-agent/adapters/text-model"
import type { ProviderConfig } from "./provider-config"

const DEFAULT_TIMEOUT_MS = 20_000
const PROBE_PROMPT = "Reply with OK."

export type TextModelHealth = {
  readonly status: "available" | "unavailable"
  readonly checkedAt: string
  readonly errorCode?: string
  readonly message?: string
}

type HealthCheckOptions = {
  readonly fetchImpl?: typeof fetch
  readonly timeoutMs?: number
  readonly now?: () => string
}

function unavailable(checkedAt: string, errorCode: string, message: string): TextModelHealth {
  return { status: "unavailable", checkedAt, errorCode, message }
}

export async function checkTextModelHealth(
  connection: ProviderConfig,
  model: string,
  options: HealthCheckOptions = {},
): Promise<TextModelHealth> {
  const checkedAt = options.now?.() ?? new Date().toISOString()
  if (connection.slot !== "text") {
    return unavailable(checkedAt, "UNSUPPORTED_SLOT", "仅支持文字模型可用性检测")
  }
  if (!connection.secret) {
    return unavailable(checkedAt, "NOT_CONFIGURED", "连接尚未配置 API Key")
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  try {
    const isAnthropic = connection.protocol === "anthropic"
    const isVertex = connection.protocol === "vertex-express" || connection.protocol === "vertex-project"
    const endpoint = connection.protocol === "vertex-project"
      ? createVertexProjectEndpoint(connection.baseUrl, model, connection.projectId ?? "", connection.location ?? "")
      : connection.protocol === "vertex-express"
        ? createVertexEndpoint(connection.baseUrl, model)
        : isAnthropic
          ? createAnthropicEndpoint(connection.baseUrl)
          : createEndpoint(connection.baseUrl)
    const headers: Record<string, string> = { "Content-Type": "application/json" }
    if (isAnthropic) {
      headers["x-api-key"] = connection.secret
      headers["anthropic-version"] = "2023-06-01"
    } else if (isVertex) {
      headers["x-goog-api-key"] = connection.secret
    } else {
      headers.Authorization = `Bearer ${connection.secret}`
    }
    const body = isVertex
      ? {
          contents: [{ role: "user", parts: [{ text: PROBE_PROMPT }] }],
          generationConfig: { maxOutputTokens: 8 },
        }
      : isAnthropic
        ? { model, max_tokens: 8, messages: [{ role: "user", content: PROBE_PROMPT }] }
        : { model, messages: [{ role: "user", content: PROBE_PROMPT }] }
    const upstream = await (options.fetchImpl ?? fetch)(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    })
    if (!upstream.ok) {
      return unavailable(checkedAt, `HTTP_${upstream.status}`, `模型推理失败（HTTP ${upstream.status}）`)
    }
    const payload = await upstream.json().catch(() => null) as ChatCompletionPayload | null
    if (!payload || !responseText(payload).trim()) {
      return unavailable(checkedAt, "EMPTY_RESPONSE", "模型返回成功，但没有生成文字")
    }
    return { status: "available", checkedAt }
  } catch (error) {
    if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) {
      return unavailable(checkedAt, "TIMEOUT", "模型推理检测超时")
    }
    return unavailable(checkedAt, "NETWORK_ERROR", "无法连接模型服务")
  } finally {
    clearTimeout(timeout)
  }
}
