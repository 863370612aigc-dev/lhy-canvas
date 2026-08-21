export type ModelModality = "text" | "image" | "video"
export type ModelClassificationConfidence = "high" | "medium" | "low"

export type ModelCatalogEntry = {
  readonly id: string
  readonly baseUrl: string
  readonly modalities: readonly ModelModality[]
  readonly guessedModalities: readonly ModelModality[]
  readonly confidence: ModelClassificationConfidence
  readonly confirmed: boolean
}

export type VideoModelProviderId =
  | "google-vertex"
  | "volcengine-ark"
  | "minimax"
  | "dashscope-wan"
  | "kling"

export type VideoModelAvailability = "available" | "needs-connection" | "unavailable"
export type VideoModelAdapterStatus = "implemented" | "unavailable"

export type VideoModelCatalogEntry = Readonly<{
  providerId: VideoModelProviderId
  providerLabel: string
  models: readonly string[]
  requiresDedicatedConnection: true
  availability: VideoModelAvailability
  adapter: VideoModelAdapterStatus
  connectionHint: string
  notes: string
}>

/**
 * Curated directory only. A model name is not an adapter and never authorizes
 * a request against another vendor's endpoint or credential.
 */
export const VIDEO_MODEL_CATALOG = [
  {
    providerId: "google-vertex",
    providerLabel: "Google Veo",
    models: ["veo-3.1-generate-001", "veo-3.1-fast-generate-001", "veo-3.1-lite-generate-001"],
    requiresDedicatedConnection: true,
    availability: "available",
    adapter: "implemented",
    connectionHint: "单独配置 Google Vertex Express / Veo 连接",
    notes: "使用 Vertex Express；不会复用其他厂商的 API Key。",
  },
  {
    providerId: "volcengine-ark",
    providerLabel: "火山 Seedance",
    models: ["doubao-seedance-1-5-pro-251215", "seedance-2.5"],
    requiresDedicatedConnection: true,
    availability: "available",
    adapter: "implemented",
    connectionHint: "单独配置火山引擎 Ark 连接",
    notes: "仅对火山 Ark endpoint 使用该连接。",
  },
  {
    providerId: "minimax",
    providerLabel: "MiniMax Hailuo",
    models: ["MiniMax-Hailuo-2.3", "MiniMax-Hailuo-2.3-Fast", "MiniMax-Hailuo-02"],
    requiresDedicatedConnection: true,
    availability: "available",
    adapter: "implemented",
    connectionHint: "需单独配置 MiniMax 官方连接",
    notes: "使用 MiniMax 官方 video_generation 任务接口；需要独立 API Key。",
  },
  {
    providerId: "dashscope-wan",
    providerLabel: "阿里 Wan",
    models: ["wan2.7-t2v-2026-06-12", "wan2.7-i2v-2026-04-25"],
    requiresDedicatedConnection: true,
    availability: "available",
    adapter: "implemented",
    connectionHint: "需单独配置阿里云 DashScope / Wan 连接",
    notes: "使用 DashScope Wan 2.7 异步视频接口；需要独立 API Key。",
  },
  {
    providerId: "kling",
    providerLabel: "Kling",
    models: [],
    requiresDedicatedConnection: true,
    availability: "needs-connection",
    adapter: "unavailable",
    connectionHint: "需单独配置 Kling 官方连接",
    notes: "当前产品系列为 Kling Video 3.0；官方 API 模型 ID 与协议尚未在本项目确认，因此不伪造请求。",
  },
] as const satisfies readonly VideoModelCatalogEntry[]

export const MODEL_CATALOG_SESSION_KEY = "asui-ai-canvas:model-catalog"
export const MODEL_CATALOG_CHANGED_EVENT = "asui-ai-canvas:model-catalog-changed"

const MODEL_MODALITIES = ["text", "image", "video"] as const
const MAX_CATALOG_ENTRIES = 5_000
const MAX_MODEL_ID_LENGTH = 512
const MAX_BASE_URL_LENGTH = 2_048

const IMAGE_MODEL_PATTERN = /(?:^|[/_.-])(?:gpt(?:-[\d.]+)?-image|dall-e|image(?:gen)?|flux|sdxl|stable-diffusion|seedream|ideogram|imagen|recraft|qwen-image|nano-?banana)(?:$|[/_.-])/i
const VIDEO_MODEL_PATTERN = /(?:^|[/_.-])(?:video|kling|seedance|veo(?:-\d+)?|sora|runway|hailuo|minimax-video|wan(?:2|3)[_.-]?\d*|luma|hunyuan-video)(?:$|[/_.-])/i
const TEXT_MODEL_PATTERN = /(?:^|[/_.-])(?:gpt(?:-[\d.]+)?|chatgpt|claude|deepseek|qwen\d*|gemini|llama|mistral|mixtral|glm\d*|command-r|phi\d*|instruct|chat)(?:$|[/_.-])/i

export function normalizeModelCatalogBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, "")
}

export function classifyModelId(id: string): {
  modalities: ModelModality[]
  confidence: ModelClassificationConfidence
} {
  const normalized = id.trim().toLowerCase()
  if (IMAGE_MODEL_PATTERN.test(normalized)) {
    return { modalities: ["image"], confidence: "high" }
  }
  if (VIDEO_MODEL_PATTERN.test(normalized)) {
    return { modalities: ["video"], confidence: "high" }
  }
  if (TEXT_MODEL_PATTERN.test(normalized)) {
    return { modalities: ["text"], confidence: "high" }
  }
  return { modalities: [], confidence: "low" }
}

function isValidHttpBaseUrl(value: string) {
  if (!value || value.length > MAX_BASE_URL_LENGTH) return false
  try {
    const url = new URL(value)
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      !url.username &&
      !url.password &&
      !url.hash
    )
  } catch {
    return false
  }
}

function normalizeModalities(value: unknown): ModelModality[] {
  if (!Array.isArray(value)) return []
  return MODEL_MODALITIES.filter((modality) => value.includes(modality))
}

function parseCatalogEntry(value: unknown): ModelCatalogEntry | null {
  if (!value || typeof value !== "object") return null
  const input = value as Record<string, unknown>
  const id = typeof input.id === "string" ? input.id.trim() : ""
  const baseUrl = typeof input.baseUrl === "string"
    ? normalizeModelCatalogBaseUrl(input.baseUrl)
    : ""
  if (!id || id.length > MAX_MODEL_ID_LENGTH || !isValidHttpBaseUrl(baseUrl)) {
    return null
  }

  const classification = classifyModelId(id)
  return {
    id,
    baseUrl,
    modalities: normalizeModalities(input.modalities),
    guessedModalities: normalizeModalities(input.guessedModalities),
    confidence:
      input.confidence === "high" || input.confidence === "medium" || input.confidence === "low"
        ? input.confidence
        : classification.confidence,
    confirmed: input.confirmed === true,
  }
}

export function parseModelCatalog(value: string | null): ModelCatalogEntry[] {
  if (!value) return []
  try {
    const parsed = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    return parsed.slice(0, MAX_CATALOG_ENTRIES).flatMap((entry) => {
      const normalized = parseCatalogEntry(entry)
      if (!normalized) return []
      const key = `${normalized.baseUrl}\n${normalized.id}`
      if (seen.has(key)) return []
      seen.add(key)
      return [normalized]
    })
  } catch {
    return []
  }
}

export function readModelCatalogFromSession(): ModelCatalogEntry[] {
  if (typeof window === "undefined") return []
  return parseModelCatalog(window.sessionStorage.getItem(MODEL_CATALOG_SESSION_KEY))
}

export function saveModelCatalogToSession(catalog: readonly ModelCatalogEntry[]) {
  const normalized = parseModelCatalog(JSON.stringify(catalog))
  window.sessionStorage.setItem(MODEL_CATALOG_SESSION_KEY, JSON.stringify(normalized))
  window.dispatchEvent(new Event(MODEL_CATALOG_CHANGED_EVENT))
}

export function mergeDiscoveredModels({
  catalog,
  baseUrl,
  modelIds,
  trustedModelIds = [],
}: {
  catalog: readonly ModelCatalogEntry[]
  baseUrl: string
  modelIds: readonly string[]
  trustedModelIds?: readonly string[]
}): ModelCatalogEntry[] {
  const normalizedBaseUrl = normalizeModelCatalogBaseUrl(baseUrl)
  if (!isValidHttpBaseUrl(normalizedBaseUrl)) return [...catalog]

  const ids = [...new Set(modelIds.map((id) => id.trim()).filter((id) => id && id.length <= MAX_MODEL_ID_LENGTH))]
  const trustedSet = new Set(trustedModelIds.map((id) => id.trim()).filter(Boolean))
  const discoveredSet = new Set(ids)
  const providerEntries = catalog
    .filter((entry) => normalizeModelCatalogBaseUrl(entry.baseUrl) === normalizedBaseUrl)
    .filter((entry) => discoveredSet.has(entry.id))
    .map((entry) => {
      if (entry.confirmed) return entry
      const guessed = classifyModelId(entry.id)
      return {
        ...entry,
        modalities: guessed.modalities,
        guessedModalities: guessed.modalities,
        confidence: guessed.confidence,
        confirmed: trustedSet.has(entry.id),
      }
    })
  const existingIds = new Set(providerEntries.map((entry) => entry.id))
  const newEntries = ids
    .filter((id) => !existingIds.has(id))
    .sort((a, b) => a.localeCompare(b))
    .map((id): ModelCatalogEntry => {
      const guessed = classifyModelId(id)
      return {
        id,
        baseUrl: normalizedBaseUrl,
        modalities: guessed.modalities,
        guessedModalities: guessed.modalities,
        confidence: guessed.confidence,
        confirmed: trustedSet.has(id),
      }
    })
  const otherEntries = catalog.filter(
    (entry) => normalizeModelCatalogBaseUrl(entry.baseUrl) !== normalizedBaseUrl
  )

  return [...providerEntries, ...newEntries, ...otherEntries]
}

export function setCatalogEntryClassification(
  catalog: readonly ModelCatalogEntry[],
  update: {
    baseUrl: string
    id: string
    modalities: readonly ModelModality[]
    confirmed: boolean
  }
): ModelCatalogEntry[] {
  const baseUrl = normalizeModelCatalogBaseUrl(update.baseUrl)
  const modalities = normalizeModalities(update.modalities)
  return catalog.map((entry) =>
    normalizeModelCatalogBaseUrl(entry.baseUrl) === baseUrl && entry.id === update.id
      ? { ...entry, modalities, confirmed: update.confirmed }
      : entry
  )
}

export function listCatalogModels(
  catalog: readonly ModelCatalogEntry[],
  {
    baseUrl,
    modality,
    includeUnconfirmed = false,
  }: {
    baseUrl: string
    modality: ModelModality
    includeUnconfirmed?: boolean
  }
) {
  const normalizedBaseUrl = normalizeModelCatalogBaseUrl(baseUrl)
  return catalog
    .filter((entry) => normalizeModelCatalogBaseUrl(entry.baseUrl) === normalizedBaseUrl)
    .filter((entry) => includeUnconfirmed || entry.confirmed)
    .filter((entry) => entry.modalities.includes(modality))
    .map((entry) => entry.id)
    .sort((a, b) => a.localeCompare(b))
}
