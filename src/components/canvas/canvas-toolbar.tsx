"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { Cancel01Icon, Key01Icon } from "@hugeicons/core-free-icons"
import { Check, Eye, EyeOff, LoaderCircle, RefreshCw, Search } from "lucide-react"

import { Button } from "@/components/ui/button"
import { DarkSelect } from "@/components/ui/dark-select"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import {
  normalizeImageModelName,
  readApiConfigFromSession,
  saveApiConfigToSession,
  type ApiConfig,
  type ProviderProtocol,
} from "@/lib/canvas/api-config"
import {
  VIDEO_MODEL_CATALOG,
  clearConnectionModelHealth,
  listCatalogModels,
  mergeDiscoveredModels,
  normalizeModelCatalogBaseUrl,
  readModelCatalogFromSession,
  saveModelCatalogToSession,
  setCatalogEntryClassification,
  setCatalogEntryHealth,
  type ModelCatalogEntry,
  type ModelModality,
} from "@/lib/canvas/model-catalog"
import { findProviderPresetId, getProviderPresetsForSlot } from "@/lib/canvas/provider-presets"
import {
  validateApiConfigDraft,
  type ConfigIssue,
} from "@/lib/canvas/api-config-validation"

type ApiConfigMode = "text" | "image" | "video"

type ServerProviderMetadata = {
  id?: string
  slot: ApiConfigMode
  protocol: ProviderProtocol
  baseUrl: string
  model: string
  configured: boolean
  projectId?: string
  location?: string
}

type ServerProviderConnection = ServerProviderMetadata & {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

type ServerProviderConnectionRegistry = {
  connections: ServerProviderConnection[]
  activeBySlot: Partial<Record<ApiConfigMode, string>>
}

const EMPTY_CONNECTION_REGISTRY: ServerProviderConnectionRegistry = {
  connections: [],
  activeBySlot: {},
}

const MODEL_MODALITY_OPTIONS = [
  { id: "text", shortLabel: "文", label: "文字" },
  { id: "image", shortLabel: "图", label: "图片" },
  { id: "video", shortLabel: "视", label: "视频" },
] as const satisfies ReadonlyArray<{
  id: ModelModality
  shortLabel: string
  label: string
}>

const MAX_VISIBLE_CATALOG_MODELS = 80

const CANVAS_AGENT_ENABLED = ["1", "true", "yes", "on"].includes(
  (process.env.NEXT_PUBLIC_CANVAS_AGENT_ENABLED ?? "").trim().toLowerCase()
)

const API_CONFIG_MODES = {
  text: {
    title: "Agent 推理",
    baseUrlKey: "textBaseUrl",
    apiKeyKey: "textApiKey",
    modelKey: "textModel",
    providerKey: "textProvider",
    connectionIdKey: "textConnectionId",
    configuredKey: "textConfigured",
    projectIdKey: "textProjectId",
    locationKey: "textLocation",
    baseUrlPlaceholder: "https://openrouter.ai/api/v1",
    modelPlaceholder: "gpt-4.1-mini",
  },
  image: {
    title: "图片生成",
    baseUrlKey: "baseUrl",
    apiKeyKey: "apiKey",
    modelKey: "model",
    providerKey: "imageProvider",
    connectionIdKey: "imageConnectionId",
    configuredKey: "imageConfigured",
    projectIdKey: "imageProjectId",
    locationKey: "imageLocation",
    baseUrlPlaceholder: "https://openrouter.ai/api/v1",
    modelPlaceholder: "由连接预设或模型目录选择",
  },
  video: {
    title: "视频生成",
    baseUrlKey: "videoBaseUrl",
    apiKeyKey: "videoApiKey",
    modelKey: "videoModel",
    providerKey: "videoProvider",
    connectionIdKey: "videoConnectionId",
    configuredKey: "videoConfigured",
    projectIdKey: "videoProjectId",
    locationKey: "videoLocation",
    baseUrlPlaceholder: "https://api.video-provider.com/v1",
    modelPlaceholder: "kling-v2.1",
  },
} as const satisfies Record<
  ApiConfigMode,
  {
    title: string
    baseUrlKey: keyof ApiConfig
    apiKeyKey: keyof ApiConfig
    modelKey: keyof ApiConfig
    providerKey: keyof ApiConfig
    connectionIdKey: keyof ApiConfig
    configuredKey: keyof ApiConfig
    projectIdKey: keyof ApiConfig
    locationKey: keyof ApiConfig
    baseUrlPlaceholder: string
    modelPlaceholder: string
  }
>

function applyServerMetadata(
  config: ApiConfig,
  metadata: readonly ServerProviderMetadata[]
): ApiConfig {
  let next = { ...config }
  for (const entry of metadata) {
    if (entry.slot === "text") {
      next = {
        ...next,
        textProvider: entry.protocol,
        textConnectionId: entry.id ?? "",
        textBaseUrl: entry.baseUrl,
        textModel: compatibleProviderModel("text", entry.protocol, entry.model || next.textModel),
        textConfigured: entry.configured,
        textApiKey: "",
        textProjectId: entry.projectId ?? "",
        textLocation: entry.location ?? "global",
      }
    } else if (entry.slot === "image") {
      next = {
        ...next,
        imageProvider: entry.protocol,
        imageConnectionId: entry.id ?? "",
        baseUrl: entry.baseUrl,
        model: compatibleProviderModel("image", entry.protocol, entry.model || next.model),
        imageConfigured: entry.configured,
        apiKey: "",
        imageProjectId: entry.projectId ?? "",
        imageLocation: entry.location ?? "global",
      }
    } else {
      next = {
        ...next,
        videoProvider: entry.protocol,
        videoConnectionId: entry.id ?? "",
        videoBaseUrl: entry.baseUrl,
        videoModel: compatibleProviderModel("video", entry.protocol, entry.model || next.videoModel),
        videoConfigured: entry.configured,
        videoApiKey: "",
        videoProjectId: entry.projectId ?? "",
        videoLocation: entry.location ?? "global",
      }
    }
  }
  return next
}

function compatibleProviderModel(slot: ApiConfigMode, protocol: ProviderProtocol, model: string): string {
  const trimmed = model.trim()
  const googleDefault = getProviderPresetsForSlot(slot).find((preset) => preset.id === (
    protocol === "vertex-project" ? "google-vertex-project" : "google-vertex-express"
  ))?.model ?? ""
  if (protocol === "vertex-express" || protocol === "vertex-project") {
    const prefix = slot === "video" ? "veo-" : "gemini-"
    return trimmed.toLowerCase().startsWith(prefix) ? trimmed : googleDefault
  }
  if (protocol === "anthropic") {
    const anthropicDefault = getProviderPresetsForSlot(slot).find((preset) => preset.id === "anthropic")?.model ?? ""
    return trimmed.toLowerCase().startsWith("claude-") ? trimmed : anthropicDefault
  }
  return trimmed
}

async function fetchServerMetadata() {
  try {
    const response = await fetch("/api/provider-config", { cache: "no-store" })
    const payload = (await response.json().catch(() => null)) as unknown
    if (!response.ok || !Array.isArray(payload)) return []
    return payload.filter((entry): entry is ServerProviderMetadata => {
      if (!entry || typeof entry !== "object") return false
      const value = entry as Partial<ServerProviderMetadata>
      return (
        (value.slot === "text" || value.slot === "image" || value.slot === "video") &&
        (value.protocol === "openai-compatible" || value.protocol === "anthropic" || value.protocol === "vertex-project" || value.protocol === "vertex-express") &&
        typeof value.baseUrl === "string" &&
        typeof value.model === "string" &&
        typeof value.configured === "boolean"
      )
    })
  } catch {
    return []
  }
}

function isServerProviderConnection(value: unknown): value is ServerProviderConnection {
  if (!value || typeof value !== "object") return false
  const connection = value as Partial<ServerProviderConnection>
  return (
    typeof connection.id === "string" &&
    typeof connection.name === "string" &&
    (connection.slot === "text" || connection.slot === "image" || connection.slot === "video") &&
    (connection.protocol === "openai-compatible" || connection.protocol === "anthropic" || connection.protocol === "vertex-project" || connection.protocol === "vertex-express") &&
    typeof connection.baseUrl === "string" &&
    typeof connection.model === "string" &&
    typeof connection.configured === "boolean" &&
    typeof connection.createdAt === "string" &&
    typeof connection.updatedAt === "string"
  )
}

async function fetchConnectionRegistry(): Promise<ServerProviderConnectionRegistry> {
  try {
    const response = await fetch("/api/provider-connections", { cache: "no-store" })
    const payload = (await response.json().catch(() => null)) as unknown
    if (!response.ok || !payload || typeof payload !== "object") return EMPTY_CONNECTION_REGISTRY
    const registry = payload as Partial<ServerProviderConnectionRegistry>
    if (!Array.isArray(registry.connections) || !registry.connections.every(isServerProviderConnection)) {
      return EMPTY_CONNECTION_REGISTRY
    }
    return {
      connections: registry.connections,
      activeBySlot: registry.activeBySlot && typeof registry.activeBySlot === "object"
        ? registry.activeBySlot
        : {},
    }
  } catch {
    return EMPTY_CONNECTION_REGISTRY
  }
}

export function CanvasApiConfigDialog({ agentEnabled = CANVAS_AGENT_ENABLED }: { agentEnabled?: boolean } = {}) {
  const [isConfigOpen, setIsConfigOpen] = useState(false)
  const [configMode, setConfigMode] = useState<ApiConfigMode>(
    agentEnabled ? "text" : "image"
  )
  const [configMessage, setConfigMessage] = useState("")
  const [configIssues, setConfigIssues] = useState<readonly ConfigIssue[]>([])
  const [isApiKeyVisible, setIsApiKeyVisible] = useState(false)
  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => {
    return readApiConfigFromSession()
  })
  const [draftConfig, setDraftConfig] = useState<ApiConfig>(() => {
    return readApiConfigFromSession()
  })
  const [draftCatalog, setDraftCatalog] = useState<ModelCatalogEntry[]>(() => {
    return readModelCatalogFromSession()
  })
  const [modelCatalogQuery, setModelCatalogQuery] = useState("")
  const [modelCatalogMessage, setModelCatalogMessage] = useState("")
  const [isPullingModels, setIsPullingModels] = useState(false)
  const [checkingModelIds, setCheckingModelIds] = useState<readonly string[]>([])
  const [connectionRegistry, setConnectionRegistry] = useState<ServerProviderConnectionRegistry>(EMPTY_CONNECTION_REGISTRY)
  const [verifiedConnectionIds, setVerifiedConnectionIds] = useState<readonly string[]>([])
  const [editingConnectionId, setEditingConnectionId] = useState<string | null>(null)
  const [connectionName, setConnectionName] = useState(
    `新建${API_CONFIG_MODES[agentEnabled ? "text" : "image"].title}连接`
  )
  const metadataRequestIdRef = useRef(0)
  const draftRevisionRef = useRef(0)

  const syncServerMetadata = useCallback(async (currentConfig = readApiConfigFromSession()) => {
    const requestId = ++metadataRequestIdRef.current
    const draftRevision = draftRevisionRef.current
    const [metadata, registry] = await Promise.all([
      fetchServerMetadata(),
      fetchConnectionRegistry(),
    ])
    if (requestId !== metadataRequestIdRef.current) return
    setConnectionRegistry(registry)
    const activeConnectionId = registry.activeBySlot[configMode]
    const activeConnection = registry.connections.find((connection) => connection.id === activeConnectionId)
    const legacyConfig = applyServerMetadata(currentConfig, metadata)
    const nextConfig = activeConnection
      ? applyServerMetadata(legacyConfig, [activeConnection])
      : legacyConfig
    saveApiConfigToSession(nextConfig)
    setApiConfig(nextConfig)
    if (draftRevision === draftRevisionRef.current) {
      setDraftConfig(nextConfig)
      setEditingConnectionId(activeConnection?.id ?? null)
      setConnectionName(activeConnection?.name ?? `新建${API_CONFIG_MODES[configMode].title}连接`)
    }
  }, [configMode])

  useEffect(() => {
    void syncServerMetadata()
    return () => {
      metadataRequestIdRef.current += 1
    }
  }, [syncServerMetadata])

  const updateDraftConfig = (key: keyof ApiConfig, value: string) => {
    draftRevisionRef.current += 1
    setConfigMessage("")
    setConfigIssues([])
    setDraftConfig((current) => ({ ...current, [key]: value }))
  }

  const updateConnectionName = (value: string) => {
    draftRevisionRef.current += 1
    setConfigMessage("")
    setConfigIssues([])
    setConnectionName(value)
  }

  useEffect(() => {
    const handleOpenApiConfig = () => {
      const currentConfig = readApiConfigFromSession()
      draftRevisionRef.current += 1
      setDraftConfig(currentConfig)
      setDraftCatalog(readModelCatalogFromSession())
      setModelCatalogQuery("")
      setModelCatalogMessage("")
      setIsPullingModels(false)
      setConfigMessage("")
      setIsApiKeyVisible(false)
      setIsConfigOpen(true)
      void syncServerMetadata(currentConfig)
    }
    window.addEventListener("asui:open-api-config", handleOpenApiConfig)
    return () =>
      window.removeEventListener("asui:open-api-config", handleOpenApiConfig)
  }, [syncServerMetadata])

  const activeMode = API_CONFIG_MODES[configMode]
  const modeConnections = connectionRegistry.connections.filter((connection) => connection.slot === configMode)
  const editingConnection = modeConnections.find((connection) => connection.id === editingConnectionId)

  const persistDraftConnection = async (modelOverride?: string) => {
    const trimmedBaseUrl = draftConfig[activeMode.baseUrlKey].trim()
    const normalizedDraft =
      configMode === "image"
        ? { ...draftConfig, model: normalizeImageModelName(draftConfig.model) }
        : draftConfig
    const replacementSecret = normalizedDraft[activeMode.apiKeyKey].trim()
    const coordinatesChanged = Boolean(editingConnection && (
      editingConnection.protocol !== normalizedDraft[activeMode.providerKey] ||
      normalizeModelCatalogBaseUrl(editingConnection.baseUrl) !== normalizeModelCatalogBaseUrl(trimmedBaseUrl) ||
      (editingConnection.projectId ?? "") !== String(normalizedDraft[activeMode.projectIdKey]).trim() ||
      (editingConnection.location ?? "global") !== String(normalizedDraft[activeMode.locationKey]).trim()
    ))
    const shouldClearHealth = Boolean(editingConnectionId && (replacementSecret || coordinatesChanged))
    const response = await fetch("/api/provider-connections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(editingConnectionId ? { id: editingConnectionId } : {}),
        name: connectionName.trim(),
        slot: configMode,
        protocol: normalizedDraft[activeMode.providerKey],
        baseUrl: trimmedBaseUrl,
        model: (modelOverride ?? normalizedDraft[activeMode.modelKey]).trim(),
        secret: replacementSecret,
        ...(normalizedDraft[activeMode.providerKey] === "vertex-project" ? {
          projectId: String(normalizedDraft[activeMode.projectIdKey]).trim(),
          location: String(normalizedDraft[activeMode.locationKey]).trim(),
        } : {}),
      }),
    })
    const metadata = (await response.json().catch(() => null)) as
      | ServerProviderConnection
      | { error?: unknown }
      | null
    if (!response.ok) {
      throw new Error(
        metadata && "error" in metadata && typeof metadata.error === "string"
          ? metadata.error
          : "配置保存失败"
      )
    }
    if (!isServerProviderConnection(metadata)) {
      throw new Error("配置服务返回了无法识别的数据")
    }
    const nextConfig = applyServerMetadata(normalizedDraft, [metadata])
    saveApiConfigToSession(nextConfig)
    setApiConfig(nextConfig)
    setDraftConfig(nextConfig)
    setEditingConnectionId(metadata.id)
    setConnectionName(metadata.name)
    setConnectionRegistry((current) => ({
      connections: [...current.connections.filter((connection) => connection.id !== metadata.id), metadata],
      activeBySlot: { ...current.activeBySlot, [metadata.slot]: metadata.id },
    }))
    const catalog = shouldClearHealth
      ? clearConnectionModelHealth(draftCatalog, { connectionId: metadata.id, baseUrl: metadata.baseUrl })
      : draftCatalog
    if (shouldClearHealth) {
      setDraftCatalog(catalog)
      saveModelCatalogToSession(catalog)
    }
    return { metadata, catalog }
  }

  const saveConfig = async () => {
    metadataRequestIdRef.current += 1
    const validation = validateApiConfigDraft({
      slot: configMode,
      protocol: draftConfig[activeMode.providerKey] as ProviderProtocol,
      baseUrl: draftConfig[activeMode.baseUrlKey].trim(),
      model: draftConfig[activeMode.modelKey],
      apiKey: draftConfig[activeMode.apiKeyKey],
      projectId: String(draftConfig[activeMode.projectIdKey]),
      location: String(draftConfig[activeMode.locationKey]),
      serverManaged: editingConnection?.configured === true,
    })
    const issues = connectionName.trim()
      ? validation.issues
      : [{ field: "protocol" as const, level: "error" as const, message: "请填写连接名称" }, ...validation.issues]
    setConfigIssues(issues)
    if (!validation.canSave || !connectionName.trim()) {
      setConfigMessage("配置还不完整，请先处理下面标出的问题。")
      return
    }
    if (configMode === "text" && editingConnectionId) {
      const selectedModel = draftConfig[activeMode.modelKey].trim()
      const selectableModels = listCatalogModels(draftCatalog, {
        connectionId: editingConnectionId,
        baseUrl: draftConfig[activeMode.baseUrlKey],
        modality: "text",
        onlyAvailable: true,
      })
      if (!selectableModels.includes(selectedModel)) {
        setConfigMessage("该文字模型尚未通过真实推理检测，不能设为 Agent 默认模型。")
        return
      }
    }
    try {
      const persisted = await persistDraftConnection()
      saveModelCatalogToSession(persisted.catalog)
      setConfigMessage("已保存并启用；尚未检测模型接口，请点击“拉取模型”更新目录。")
    } catch (error) {
      setConfigMessage(error instanceof Error ? error.message : "配置保存失败")
    }
  }

  const selectConnection = async (connection: ServerProviderConnection) => {
    metadataRequestIdRef.current += 1
    setConfigMessage("")
    setConfigIssues([])
    try {
      const response = await fetch("/api/provider-connections", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slot: connection.slot, connectionId: connection.id }),
      })
      const metadata = (await response.json().catch(() => null)) as ServerProviderConnection | { error?: unknown } | null
      if (!response.ok || !isServerProviderConnection(metadata)) {
        throw new Error(metadata && "error" in metadata && typeof metadata.error === "string" ? metadata.error : "切换连接失败")
      }
      const nextConfig = applyServerMetadata(apiConfig, [metadata])
      saveApiConfigToSession(nextConfig)
      setApiConfig(nextConfig)
      setDraftConfig(nextConfig)
      setEditingConnectionId(metadata.id)
      setConnectionName(metadata.name)
      setConnectionRegistry((current) => ({
        ...current,
        activeBySlot: { ...current.activeBySlot, [metadata.slot]: metadata.id },
      }))
    } catch (error) {
      setConfigMessage(error instanceof Error ? error.message : "切换连接失败")
    }
  }

  const beginNewConnection = () => {
    draftRevisionRef.current += 1
    setEditingConnectionId(null)
    setConnectionName(`新建${activeMode.title}连接`)
    setConfigMessage("")
    setConfigIssues([])
    setIsApiKeyVisible(false)
    setDraftConfig((current) => ({
      ...current,
      [activeMode.providerKey]: "openai-compatible",
      [activeMode.baseUrlKey]: "",
      [activeMode.apiKeyKey]: "",
      [activeMode.modelKey]: "",
      [activeMode.configuredKey]: false,
      [activeMode.projectIdKey]: "",
      [activeMode.locationKey]: "global",
    }))
  }

  const removeConnection = async () => {
    if (!editingConnectionId) return
    metadataRequestIdRef.current += 1
    const response = await fetch(`/api/provider-connections?id=${encodeURIComponent(editingConnectionId)}`, {
      method: "DELETE",
    })
    const registry = (await response.json().catch(() => null)) as ServerProviderConnectionRegistry | { error?: unknown } | null
    if (!response.ok || !registry || !("connections" in registry) || !Array.isArray(registry.connections)) {
      setConfigMessage(registry && "error" in registry && typeof registry.error === "string" ? registry.error : "删除连接失败")
      return
    }
    setConnectionRegistry(registry)
    const replacementId = registry.activeBySlot[configMode]
    const replacement = registry.connections.find((connection) => connection.id === replacementId)
    if (replacement) {
      const nextConfig = applyServerMetadata(apiConfig, [replacement])
      saveApiConfigToSession(nextConfig)
      setApiConfig(nextConfig)
      setDraftConfig(nextConfig)
      setEditingConnectionId(replacement.id)
      setConnectionName(replacement.name)
      setConfigMessage("连接已删除，已启用同类中的最近连接。")
    } else {
      beginNewConnection()
      setConfigMessage("连接已删除。")
    }
  }

  const activeProvider = draftConfig[activeMode.providerKey] as ProviderProtocol
  const providerPresets = getProviderPresetsForSlot(configMode)
  const activePresetId = findProviderPresetId(configMode, activeProvider, draftConfig[activeMode.baseUrlKey])
  const activeConfigured = editingConnection?.configured === true
  const saveSucceeded = configMessage.startsWith("已保存并启用")
  const activeBaseUrl = draftConfig[activeMode.baseUrlKey]
  const normalizedActiveBaseUrl = normalizeModelCatalogBaseUrl(activeBaseUrl)
  const providerCatalog = draftCatalog.filter(
    (entry) => editingConnectionId
      ? entry.connectionId === editingConnectionId || (
        !entry.connectionId && normalizeModelCatalogBaseUrl(entry.baseUrl) === normalizedActiveBaseUrl
      )
      : !entry.connectionId && normalizeModelCatalogBaseUrl(entry.baseUrl) === normalizedActiveBaseUrl
  )
  const normalizedCatalogQuery = modelCatalogQuery.trim().toLowerCase()
  const filteredProviderCatalog = providerCatalog
    .filter((entry) => !normalizedCatalogQuery || entry.id.toLowerCase().includes(normalizedCatalogQuery))
    .slice(0, MAX_VISIBLE_CATALOG_MODELS)
  const confirmedActiveModels = listCatalogModels(draftCatalog, {
    connectionId: editingConnectionId ?? undefined,
    baseUrl: activeBaseUrl,
    modality: configMode,
    onlyAvailable: configMode === "text",
  })

  const applyProviderPreset = (presetId: string) => {
    const preset = providerPresets.find((entry) => entry.id === presetId)
    if (!preset) return
    draftRevisionRef.current += 1
    setConfigMessage("")
    setDraftConfig((current) => ({
      ...current,
      [activeMode.providerKey]: preset.protocol,
      [activeMode.baseUrlKey]: preset.baseUrl,
      [activeMode.modelKey]: preset.model,
      [activeMode.projectIdKey]: preset.projectId ?? "",
      [activeMode.locationKey]: preset.location ?? "global",
    }))
  }
  const videoPresetIdByProvider = {
    "google-vertex": "google-vertex-express",
    "volcengine-ark": "volcengine",
    minimax: "minimax",
    "dashscope-wan": "dashscope-wan",
    kling: "kling",
  } as const

  const pullModels = async () => {
    metadataRequestIdRef.current += 1
    let parsedBaseUrl: URL
    try {
      parsedBaseUrl = new URL(activeBaseUrl.trim())
      if (
        (parsedBaseUrl.protocol !== "http:" && parsedBaseUrl.protocol !== "https:") ||
        parsedBaseUrl.username ||
        parsedBaseUrl.password
      ) {
        throw new Error("invalid")
      }
    } catch {
      setConfigMessage("请先填写正确的 Base URL，再拉取模型。")
      return
    }

    setIsPullingModels(true)
    setConfigMessage("")
    setModelCatalogMessage("")
    try {
      if (!connectionName.trim()) throw new Error("请先填写连接名称")
      const persisted = await persistDraftConnection()
      const configured = persisted.metadata
      const response = await fetch("/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slot: configMode,
          protocol: activeProvider,
        }),
      })
      const payload = (await response.json().catch(() => null)) as {
        models?: unknown
        error?: unknown
        discovery?: unknown
      } | null
      if (!response.ok) {
        throw new Error(
          typeof payload?.error === "string" ? payload.error : "模型清单拉取失败"
        )
      }
      if (!Array.isArray(payload?.models) || !payload.models.every((model) => typeof model === "string")) {
        throw new Error("模型服务返回了无法识别的数据")
      }

      const nextCatalog = mergeDiscoveredModels({
        catalog: persisted.catalog,
        connectionId: configured.id,
        baseUrl: configured.baseUrl,
        modelIds: payload.models as string[],
        trustedModelIds:
          payload.discovery === "manual" ||
          payload.discovery === "verified" ||
          payload.discovery === "official" ||
          payload.discovery === "fallback"
            ? payload.models as string[]
            : [],
      })
      setDraftCatalog(nextCatalog)
      saveModelCatalogToSession(nextCatalog)
      setVerifiedConnectionIds((current) => current.includes(configured.id) ? current : [...current, configured.id])
      setModelCatalogQuery("")
      setModelCatalogMessage(
        payload.models.length > 0
          ? payload.discovery === "verified"
            ? `Vertex Express 接口检测成功；官方接口不提供模型列表，已载入 ${payload.models.length} 个已知模型建议。`
            : payload.discovery === "official"
              ? `模型目录拉取成功；已从 Google 官方目录载入 ${payload.models.length} 个模型；分类已确认并已加入对应下拉。`
            : payload.discovery === "fallback"
              ? `接口检测完成；Google 官方目录暂时不可用，已载入 ${payload.models.length} 个安全兜底模型。`
            : payload.discovery === "manual"
                ? `接口检测完成；已载入 ${payload.models.length} 个服务端模型建议；已按已知能力分类确认，仍可手动调整分类。`
                : `模型目录拉取成功；已载入 ${payload.models.length} 个模型；名称分类仅是推测，请确认后使用。`
          : "接口检测完成；模型目录返回为空。"
      )
    } catch (error) {
      setConfigMessage(error instanceof Error ? error.message : "模型清单拉取失败")
    } finally {
      setIsPullingModels(false)
    }
  }

  const toggleCatalogModality = (entry: ModelCatalogEntry, modality: ModelModality) => {
    const modalities = entry.modalities.includes(modality)
      ? entry.modalities.filter((value) => value !== modality)
      : [...entry.modalities, modality]
    const nextCatalog = setCatalogEntryClassification(draftCatalog, {
      connectionId: entry.connectionId ?? editingConnectionId ?? undefined,
      baseUrl: entry.baseUrl,
      id: entry.id,
      modalities,
      confirmed: false,
    })
    setDraftCatalog(nextCatalog)
    saveModelCatalogToSession(nextCatalog)
  }

  const confirmCatalogEntry = (entry: ModelCatalogEntry) => {
    const nextCatalog = setCatalogEntryClassification(draftCatalog, {
      connectionId: entry.connectionId ?? editingConnectionId ?? undefined,
      baseUrl: entry.baseUrl,
      id: entry.id,
      modalities: entry.modalities,
      confirmed: true,
    })
    setDraftCatalog(nextCatalog)
    saveModelCatalogToSession(nextCatalog)
  }

  const setDefaultModel = async (entry: ModelCatalogEntry) => {
    if (!entry.modalities.includes(configMode)) return
    if (configMode === "text" && entry.health?.status !== "available") return
    updateDraftConfig(activeMode.modelKey, entry.id)
    if (configMode !== "text") return
    try {
      await persistDraftConnection(entry.id)
      setModelCatalogMessage(`已将 ${entry.id} 设为当前 Agent 默认模型。`)
    } catch (error) {
      setConfigMessage(error instanceof Error ? error.message : "默认模型保存失败")
    }
  }

  const checkCatalogModel = async (entry: ModelCatalogEntry) => {
    const connectionId = entry.connectionId ?? editingConnectionId
    if (
      configMode !== "text" ||
      !connectionId ||
      !entry.confirmed ||
      !entry.modalities.includes("text") ||
      checkingModelIds.length > 0
    ) return
    setCheckingModelIds((current) => current.includes(entry.id) ? current : [...current, entry.id])
    setModelCatalogMessage("")
    try {
      const response = await fetch("/api/models/health", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId, model: entry.id }),
        signal: AbortSignal.timeout(25_000),
      })
      const payload = (await response.json().catch(() => null)) as {
        status?: unknown
        checkedAt?: unknown
        errorCode?: unknown
        message?: unknown
        error?: unknown
      } | null
      if (!response.ok) {
        throw new Error(typeof payload?.error === "string" ? payload.error : "模型推理检测失败")
      }
      if (
        (payload?.status !== "available" && payload?.status !== "unavailable") ||
        typeof payload.checkedAt !== "string"
      ) {
        throw new Error("模型检测服务返回了无法识别的数据")
      }
      const nextCatalog = setCatalogEntryHealth(draftCatalog, {
        connectionId,
        baseUrl: entry.baseUrl,
        id: entry.id,
        health: {
          status: payload.status,
          checkedAt: payload.checkedAt,
          ...(typeof payload.errorCode === "string" ? { errorCode: payload.errorCode } : {}),
          ...(typeof payload.message === "string" ? { message: payload.message } : {}),
        },
      })
      setDraftCatalog(nextCatalog)
      saveModelCatalogToSession(nextCatalog)
      setModelCatalogMessage(
        payload.status === "available"
          ? `${entry.id} 已完成真实推理检测，可用于 Agent。`
          : `${entry.id} 当前不可用：${typeof payload.message === "string" ? payload.message : "推理请求失败"}`
      )
    } catch (error) {
      const message = error instanceof DOMException && error.name === "TimeoutError"
        ? "本机模型检测请求超时"
        : error instanceof Error
          ? error.message
          : "模型推理检测失败"
      const nextCatalog = setCatalogEntryHealth(draftCatalog, {
        connectionId,
        baseUrl: entry.baseUrl,
        id: entry.id,
        health: {
          status: "unavailable",
          checkedAt: new Date().toISOString(),
          errorCode: "LOCAL_REQUEST_ERROR",
          message,
        },
      })
      setDraftCatalog(nextCatalog)
      saveModelCatalogToSession(nextCatalog)
      setModelCatalogMessage(`${entry.id} 当前不可用：${message}`)
    } finally {
      setCheckingModelIds((current) => current.filter((id) => id !== entry.id))
    }
  }

  return (
    <>
      {isConfigOpen && (
        <div
          className="canvas-api-config-backdrop fixed inset-0 flex items-center justify-center bg-background/45 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="api-config-title"
          onPointerDown={() => setIsConfigOpen(false)}
        >
          <form
            className="canvas-modal-surface flex h-[min(760px,calc(100vh-2rem))] w-full max-w-4xl flex-col overflow-hidden rounded-2xl"
            onPointerDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault()
              void saveConfig()
            }}
          >
            <div className="shrink-0 px-5 pt-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                      <HugeiconsIcon icon={Key01Icon} size={16} strokeWidth={1.7} />
                    </div>
                    <div>
                      <h2 id="api-config-title" className="text-base font-semibold leading-none">
                        API 配置
                      </h2>
                      <p className="mt-1 text-xs text-muted-foreground">多组连接独立保存，节点使用当前启用连接</p>
                    </div>
                  </div>
                </div>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="关闭 API 配置"
                  onClick={() => setIsConfigOpen(false)}
                >
                  <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.7} />
                </Button>
              </div>
              <Separator className="my-5" />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
              <div
                className={`api-config-mode-tabs mb-5 ${agentEnabled ? "is-agent-enabled" : ""}`}
                role="tablist"
                aria-label="生成类型"
              >
                <span
                  className={`api-config-mode-tabs__indicator api-config-mode-tabs__indicator--${configMode}`}
                  aria-hidden="true"
                />
                {agentEnabled ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={configMode === "text"}
                    className={`api-config-mode-tabs__tab ${
                      configMode === "text" ? "api-config-mode-tabs__tab--active" : ""
                    }`}
                    onClick={() => {
                      setConfigMode("text")
                      setConfigMessage("")
                    }}
                  >
                    <span>Agent 推理</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  role="tab"
                  aria-selected={configMode === "image"}
                  className={`api-config-mode-tabs__tab ${
                    configMode === "image" ? "api-config-mode-tabs__tab--active" : ""
                  }`}
                  onClick={() => {
                    setConfigMode("image")
                    setConfigMessage("")
                  }}
                >
                  <span>图片生成</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={configMode === "video"}
                  className={`api-config-mode-tabs__tab ${
                    configMode === "video" ? "api-config-mode-tabs__tab--active" : ""
                  }`}
                  onClick={() => {
                    setConfigMode("video")
                    setConfigMessage("")
                  }}
                >
                  <span>视频生成</span>
                </button>
              </div>

              <div className="provider-workbench">
                <section className="provider-workbench__connections" aria-label={`${activeMode.title}连接`}>
                  <div className="provider-workbench__connections-header">
                    <div>
                      <strong>{activeMode.title}连接</strong>
                      <span>{modeConnections.length}</span>
                    </div>
                    <button
                      type="button"
                      aria-label={`新建${activeMode.title}连接`}
                      onClick={beginNewConnection}
                    >
                      新建
                    </button>
                  </div>
                  <div className="provider-workbench__connection-list">
                    {modeConnections.length > 0 ? modeConnections.map((connection) => {
                      const isActive = connectionRegistry.activeBySlot[configMode] === connection.id
                      const isEditing = editingConnectionId === connection.id
                      return (
                        <button
                          type="button"
                          key={connection.id}
                          aria-label={`${connection.name}${isActive ? " 当前连接" : ""}`}
                          className={`${isActive ? "is-active" : ""} ${isEditing ? "is-editing" : ""}`}
                          onClick={() => void selectConnection(connection)}
                        >
                          <span className="provider-workbench__connection-title">
                            <i aria-hidden="true" />
                            <strong>{connection.name}</strong>
                            {isActive ? <em>当前</em> : null}
                          </span>
                          <small>{connection.model || "未选择模型"}</small>
                          {verifiedConnectionIds.includes(connection.id) ? (
                            <span className="provider-workbench__connection-verification">接口已检测</span>
                          ) : null}
                        </button>
                      )
                    }) : (
                      <p className="provider-workbench__empty">还没有连接。点击“新建”添加一个服务商。</p>
                    )}
                  </div>
                </section>

                <div className="provider-workbench__editor">
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="provider-connection-name">连接名称</Label>
                      <Input
                        id="provider-connection-name"
                        value={connectionName}
                        onChange={(event) => updateConnectionName(event.target.value)}
                        placeholder={`${activeMode.title}连接名称`}
                        className="rounded-xl"
                      />
                    </div>
                <div className="space-y-1.5">
                  <Label>服务商 / 接口协议</Label>
                  <DarkSelect
                    ariaLabel="服务商 / 接口协议"
                    value={activePresetId}
                    options={providerPresets.map((preset) => ({ value: preset.id, label: preset.label, description: preset.description }))}
                    onChange={applyProviderPreset}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Google AI Studio、Vertex 项目 API Key、Vertex Express 是三种独立连接，Key 不能混用。
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="api-base-url">{activeMode.title} Base URL</Label>
                  <Input
                    id="api-base-url"
                    value={draftConfig[activeMode.baseUrlKey]}
                    onChange={(event) => updateDraftConfig(activeMode.baseUrlKey, event.target.value)}
                    placeholder={activeMode.baseUrlPlaceholder}
                    className="rounded-xl"
                  />
                  <p className="text-[11px] text-muted-foreground">这里填接口地址，不填 sk- 开头的 Key。</p>
                </div>

                {activeProvider === "vertex-project" ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="vertex-project-id">Vertex Project ID</Label>
                      <Input
                        id="vertex-project-id"
                        value={String(draftConfig[activeMode.projectIdKey])}
                        onChange={(event) => updateDraftConfig(activeMode.projectIdKey, event.target.value)}
                        placeholder="例如 neat-gasket-504407-s6"
                        className="rounded-xl"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="vertex-location">Vertex Location</Label>
                      <Input
                        id="vertex-location"
                        value={String(draftConfig[activeMode.locationKey])}
                        onChange={(event) => updateDraftConfig(activeMode.locationKey, event.target.value)}
                        placeholder="global"
                        className="rounded-xl"
                      />
                    </div>
                    <p className="text-[11px] text-muted-foreground sm:col-span-2">
                      项目 API Key 会调用 projects/&lt;Project ID&gt;/locations/&lt;Location&gt; 路径；不要选择 Vertex Express。
                    </p>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <Label htmlFor="api-key">{activeMode.title} API Key</Label>
                  <div className="relative">
                    <Input
                      id="api-key"
                      type={isApiKeyVisible ? "text" : "password"}
                      value={draftConfig[activeMode.apiKeyKey]}
                      onChange={(event) => updateDraftConfig(activeMode.apiKeyKey, event.target.value)}
                      placeholder={activeConfigured ? "••••••••••••  已安全保管" : "粘贴 API Key"}
                      className="rounded-xl pr-10"
                    />
                    <button
                      type="button"
                      className="absolute inset-y-0 right-2 inline-flex items-center text-muted-foreground hover:text-foreground"
                      aria-label={isApiKeyVisible ? "隐藏 API Key" : "显示 API Key"}
                      onClick={() => setIsApiKeyVisible((visible) => !visible)}
                    >
                      {isApiKeyVisible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {draftConfig[activeMode.apiKeyKey].trim()
                        ? "新 Key 待发送到本机服务；保存后输入框会立即清空。"
                      : activeConfigured
                        ? "已安全保管（前端不会读取或回显）。"
                        : "未配置。也可通过 LHY_PROVIDER_*_SECRET 环境变量提供。"}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="api-model">{activeMode.title}模型名</Label>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="rounded-lg"
                      disabled={isPullingModels}
                      onClick={() => void pullModels()}
                    >
                      {isPullingModels ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="size-3.5" />
                      )}
                      拉取模型
                    </Button>
                  </div>
                  <Input
                    id="api-model"
                    list="api-model-catalog-options"
                    value={draftConfig[activeMode.modelKey]}
                    onChange={(event) => updateDraftConfig(activeMode.modelKey, event.target.value)}
                    onFocus={(event) => event.currentTarget.select()}
                    placeholder={activeMode.modelPlaceholder}
                    className="rounded-xl"
                  />
                  <datalist id="api-model-catalog-options">
                    {confirmedActiveModels.map((model) => (
                      <option key={model} value={model} />
                    ))}
                  </datalist>
                </div>
              </div>

              {configMode === "video" ? (
                <section className="video-model-directory" aria-label="统一视频模型目录">
                  <header>
                    <div>
                      <h3>统一视频模型目录</h3>
                      <p>这里集中选厂商和模型；不同厂商仍需各自授权，连接成功后模型才会进入视频节点。</p>
                    </div>
                  </header>
                  <div className="video-model-directory__list">
                    {VIDEO_MODEL_CATALOG.map((provider) => (
                      <article key={provider.providerId}>
                        <div className="video-model-directory__provider">
                          <strong>{provider.providerLabel}</strong>
                          <span className={`is-${provider.availability}`}>
                            {provider.availability === "available" ? "适配器已接入" : provider.availability === "needs-connection" ? "需要连接" : "暂不可用"}
                          </span>
                        </div>
                        <div className="video-model-directory__models">
                          {provider.models.length > 0
                            ? provider.models.map((model) => <span key={model}>{model}</span>)
                            : <span>连接后从官方目录拉取</span>}
                        </div>
                        <button type="button" aria-label={`配置 ${provider.providerLabel}`} onClick={() => applyProviderPreset(videoPresetIdByProvider[provider.providerId])}>
                          配置此厂商
                        </button>
                      </article>
                    ))}
                  </div>
                </section>
              ) : null}

              {providerCatalog.length > 0 ? (
                <section className="api-model-catalog" aria-label="模型目录">
                  <div className="api-model-catalog__header">
                    <div>
                      <h3>模型目录</h3>
                        <p>{configMode === "text"
                          ? "“拉取模型”只更新目录；“分类已确认”只说明用途。文字模型还需逐个执行真实推理检测，只有“推理可用”的模型才会进入 Agent 下拉。"
                          : "“新建”只创建服务商/API 连接；“拉取模型”只更新当前连接的模型目录。勾选模型能力，再确认分类；分类已确认不代表 API 一定可用。"}</p>
                    </div>
                    <span>{providerCatalog.length}</span>
                  </div>
                  {providerCatalog.length > 8 ? (
                    <label className="api-model-catalog__search">
                      <Search className="size-3.5" aria-hidden="true" />
                      <span className="sr-only">搜索模型</span>
                      <input
                        value={modelCatalogQuery}
                        onChange={(event) => setModelCatalogQuery(event.target.value)}
                        placeholder="搜索模型 ID"
                      />
                    </label>
                  ) : null}
                  <div className="api-model-catalog__list">
                    {filteredProviderCatalog.map((entry) => (
                      <div className={`api-model-catalog__row${configMode === "text" ? " is-text" : ""}`} key={`${entry.baseUrl}:${entry.id}`}>
                        <button
                          type="button"
                          className="api-model-catalog__model"
                          aria-label={`设为默认模型 ${entry.id}`}
                          title={entry.modalities.includes(configMode)
                            ? configMode === "text" && entry.health?.status !== "available"
                              ? "先完成真实推理检测"
                              : "设为当前类型的默认模型"
                            : "先勾选当前类型"}
                          disabled={!entry.modalities.includes(configMode) || (configMode === "text" && entry.health?.status !== "available")}
                          onClick={() => void setDefaultModel(entry)}
                        >
                          {entry.id}
                        </button>
                        <span className={`api-model-catalog__status ${entry.confirmed ? "is-confirmed" : ""}`}>
                          {entry.confirmed ? "分类已确认" : "名称推测"}
                        </span>
                        <div className="api-model-catalog__modalities" aria-label={`${entry.id} 模型分类`}>
                          {MODEL_MODALITY_OPTIONS.map((option) => {
                            const checked = entry.modalities.includes(option.id)
                            return (
                              <button
                                key={option.id}
                                type="button"
                                role="checkbox"
                                aria-checked={checked}
                                aria-label={`${entry.id} ${option.label}模型`}
                                title={`${option.label}模型`}
                                className={checked ? "is-checked" : ""}
                                onClick={() => toggleCatalogModality(entry, option.id)}
                              >
                                {option.shortLabel}
                              </button>
                            )
                          })}
                        </div>
                        <Button
                          type="button"
                          size="xs"
                          variant={entry.confirmed ? "secondary" : "outline"}
                          className="api-model-catalog__confirm"
                          aria-label={`确认 ${entry.id} 分类`}
                          onClick={() => confirmCatalogEntry(entry)}
                        >
                          {entry.confirmed ? "分类已确认" : "确认分类"}
                        </Button>
                        {configMode === "text" ? (
                          <Button
                            type="button"
                            size="xs"
                            variant={entry.health?.status === "available" ? "secondary" : "outline"}
                            className={`api-model-catalog__health is-${entry.health?.status ?? "unknown"}`}
                            aria-label={`检测模型 ${entry.id}`}
                            title={entry.health?.message ?? "发送一次最小文字请求，验证当前连接与模型可真实推理"}
                            disabled={
                              checkingModelIds.length > 0 ||
                              !entry.confirmed ||
                              !entry.modalities.includes("text") ||
                              !editingConnectionId
                            }
                            onClick={() => void checkCatalogModel(entry)}
                          >
                            {checkingModelIds.includes(entry.id)
                              ? <><LoaderCircle className="size-3 animate-spin" />检测中</>
                              : entry.health?.status === "available"
                                ? "推理可用"
                                : entry.health?.status === "unavailable"
                                  ? "当前不可用"
                                  : "未检测"}
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  {providerCatalog.length > filteredProviderCatalog.length ? (
                    <p className="api-model-catalog__limit">
                      当前显示前 {MAX_VISIBLE_CATALOG_MODELS} 项，请用搜索框缩小范围。
                    </p>
                  ) : null}
                </section>
              ) : null}

              {modelCatalogMessage ? (
                <div className="mt-3 rounded-xl border border-primary/20 bg-primary/8 p-3 text-xs leading-relaxed text-muted-foreground">
                  {modelCatalogMessage}
                </div>
              ) : null}

              <div className="mt-5 rounded-2xl border border-dashed bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
                {configMode === "text"
                  ? "说明：这里配置的是 Agent 推理模型，负责理解需求、识别并调用正确的 Skill、真正优化提示词、处理参考图信息并决定下一步；图片和视频由对应生成模型负责。它可以是支持推理和结构化输出的文字模型，不需要再单独配置一个推理入口。未配置或失败时自动使用本地规则。"
                  : configMode === "image"
                    ? "说明：图片节点和批注生成会读取图片生成配置；未配置时使用本地演示生成器。"
                    : "说明：视频节点会读取视频生成配置；MiniMax Hailuo、阿里 Wan、Google Veo 和火山 Seedance 使用各自独立连接，未配置时停留在本地占位流程；Kling 官方协议尚未确认，当前不可用。"}
                Key 不写入 localStorage、sessionStorage、画布或备份；连接清单在本机加密保存，主密钥由当前 Windows 用户的 DPAPI 保护，前端不会读取或回显已保存的 Key。
              </div>
              {configMessage ? (
                <div className={`mt-3 rounded-2xl border p-3 text-xs ${saveSucceeded ? "border-primary/25 bg-primary/8 text-primary" : "border-destructive/30 bg-destructive/10 text-destructive"}`}>
                  {configMessage}
                </div>
              ) : null}
              {configIssues.length > 0 ? (
                <ul className="mt-3 space-y-2" aria-label="配置检查结果">
                  {configIssues.map((issue) => (
                    <li
                      key={`${issue.field}-${issue.level}`}
                      role="status"
                      aria-label={issue.message}
                      className={`rounded-2xl border p-3 text-xs ${
                        issue.level === "error"
                          ? "border-destructive/30 bg-destructive/10 text-destructive"
                          : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                      }`}
                    >
                      {issue.message}
                    </li>
                  ))}
                </ul>
              ) : null}

                </div>
              </div>
            </div>

            <div className="flex shrink-0 justify-end gap-2 border-t px-5 py-4">
              {editingConnectionId ? (
                <Button type="button" variant="ghost" className="mr-auto rounded-xl" onClick={() => void removeConnection()}>
                  删除当前连接
                </Button>
              ) : null}
              <Button type="button" variant="outline" className="rounded-xl" onClick={() => setIsConfigOpen(false)}>
                取消
              </Button>
              <Button type="submit" className="rounded-xl" aria-label={saveSucceeded ? "已保存" : "保存并启用连接"}>
                {saveSucceeded ? <><Check className="size-3.5" />已保存</> : "保存并启用连接"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}
