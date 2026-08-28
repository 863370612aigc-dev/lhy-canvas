import type { ProviderProtocol } from "./api-config"
import type { ProviderPresetSlot } from "./provider-presets"

/**
 * Check a provider configuration before it is saved.
 *
 * Saving only checked that a non-empty Base URL started with http, so a blank
 * Base URL, a blank model, or a blank key all saved cleanly and failed later —
 * after the user had waited on a generation. Every problem that makes a
 * configuration unable to run is reported here instead, and all of them at
 * once, so setup is not a guessing game.
 *
 * All checks are static. Nothing here contacts the provider.
 */

export type ConfigIssueField = "baseUrl" | "model" | "apiKey" | "protocol" | "projectId" | "location"

export type ConfigIssue = {
  readonly field: ConfigIssueField
  /** `error` blocks the save; `warning` explains a likely mistake. */
  readonly level: "error" | "warning"
  readonly message: string
}

export type ApiConfigDraft = {
  readonly slot: ProviderPresetSlot
  readonly protocol: ProviderProtocol
  readonly baseUrl: string
  readonly model: string
  readonly apiKey: string
  readonly projectId?: string
  readonly location?: string
  /** True when the slot comes from server environment variables. */
  readonly serverManaged?: boolean
}

export type ApiConfigValidation = {
  readonly issues: readonly ConfigIssue[]
  readonly canSave: boolean
}

/** Protocols that can serve each slot. Anthropic's API is text-only. */
const SLOT_PROTOCOLS: Record<ProviderPresetSlot, readonly ProviderProtocol[]> = {
  text: ["openai-compatible", "anthropic", "vertex-project", "vertex-express"],
  image: ["openai-compatible", "vertex-project", "vertex-express"],
  video: ["openai-compatible", "vertex-project", "vertex-express"],
}

const SLOT_LABEL: Record<ProviderPresetSlot, string> = {
  text: "文本",
  image: "图片",
  video: "视频",
}

/** Endpoint paths people paste in place of the base. */
const ENDPOINT_SUFFIXES = [
  "/chat/completions",
  "/completions",
  "/embeddings",
  "/images/generations",
  "/responses",
]

function looksLikeApiKey(value: string) {
  return /^(sk-|pk-|key-|Bearer\s)/i.test(value)
}

function checkBaseUrl(baseUrl: string, issues: ConfigIssue[]) {
  const value = baseUrl.trim()
  if (!value) {
    issues.push({ field: "baseUrl", level: "error", message: "请填写 Base URL" })
    return
  }

  if (looksLikeApiKey(value)) {
    issues.push({
      field: "baseUrl",
      level: "error",
      message: "这看起来是 API Key，请填到下面的 API Key 一栏，Base URL 填接口地址",
    })
    return
  }

  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    issues.push({
      field: "baseUrl",
      level: "error",
      message: "Base URL 要填完整接口地址，例如 https://openrouter.ai/api/v1",
    })
    return
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    issues.push({
      field: "baseUrl",
      level: "error",
      message: "Base URL 只支持 http 或 https",
    })
    return
  }

  if (parsed.username || parsed.password) {
    issues.push({
      field: "baseUrl",
      level: "error",
      message: "请勿把账号或密钥写进 Base URL，它会随日志外泄；密钥请填到 API Key 一栏",
    })
    return
  }

  const path = parsed.pathname.replace(/\/$/, "")
  if (ENDPOINT_SUFFIXES.some((suffix) => path.endsWith(suffix))) {
    issues.push({
      field: "baseUrl",
      level: "warning",
      message: "这像是具体接口地址而不是 Base URL，通常填到 /v1 为止即可",
    })
  }
}

export function validateApiConfigDraft(draft: ApiConfigDraft): ApiConfigValidation {
  const issues: ConfigIssue[] = []

  checkBaseUrl(draft.baseUrl, issues)

  if (!draft.model.trim()) {
    issues.push({ field: "model", level: "error", message: "请填写模型名称" })
  }

  // A blank key is only *probably* a mistake. It is legitimate when the secret
  // comes from LHY_PROVIDER_*_SECRET, when the server already holds one from an
  // earlier save (the field never echoes it back, so editing just the model
  // leaves this empty), or when the endpoint needs no auth. Blocking would
  // break all three, so this warns.
  if (!draft.serverManaged && !draft.apiKey.trim()) {
    issues.push({
      field: "apiKey",
      level: "warning",
      message: "未填写 API Key；若密钥来自环境变量或此前已保存可忽略，否则生成时会鉴权失败",
    })
  }

  if (!SLOT_PROTOCOLS[draft.slot].includes(draft.protocol)) {
    issues.push({
      field: "protocol",
      level: "error",
      message: `该协议不支持${SLOT_LABEL[draft.slot]}生成，请改选其他服务商`,
    })
  }

  if (draft.protocol === "vertex-project") {
    if (!draft.projectId?.trim() || !/^[a-z][a-z0-9-]{4,62}$/.test(draft.projectId.trim())) {
      issues.push({
        field: "projectId",
        level: "error",
        message: "请填写正确的 Google Cloud Project ID",
      })
    }
    if (!draft.location?.trim() || !/^[a-z0-9-]{2,63}$/.test(draft.location.trim())) {
      issues.push({
        field: "location",
        level: "error",
        message: "请填写 Vertex Location，例如 global",
      })
    }
  }

  return {
    issues,
    canSave: !issues.some((issue) => issue.level === "error"),
  }
}
