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
  listCatalogModels,
  mergeDiscoveredModels,
  normalizeModelCatalogBaseUrl,
  readModelCatalogFromSession,
  saveModelCatalogToSession,
  setCatalogEntryClassification,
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
  slot: ApiConfigMode
  protocol: ProviderProtocol
  baseUrl: string
  model: string
  configured: boolean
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
    configuredKey: "textConfigured",
    baseUrlPlaceholder: "https://openrouter.ai/api/v1",
    modelPlaceholder: "gpt-4.1-mini",
  },
  image: {
    title: "图片生成",
    baseUrlKey: "baseUrl",
    apiKeyKey: "apiKey",
    modelKey: "model",
    providerKey: "imageProvider",
    configuredKey: "imageConfigured",
    baseUrlPlaceholder: "https://openrouter.ai/api/v1",
    modelPlaceholder: "gpt-image-1",
  },
  video: {
    title: "视频生成",
    baseUrlKey: "videoBaseUrl",
    apiKeyKey: "videoApiKey",
    modelKey: "videoModel",
    providerKey: "videoProvider",
    configuredKey: "videoConfigured",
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
    configuredKey: keyof ApiConfig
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
        textBaseUrl: entry.baseUrl,
        textModel: compatibleProviderModel("text", entry.protocol, entry.model || next.textModel),
        textConfigured: entry.configured,
        textApiKey: "",
      }
    } else if (entry.slot === "image") {
      next = {
        ...next,
        imageProvider: entry.protocol,
        baseUrl: entry.baseUrl,
        model: compatibleProviderModel("image", entry.protocol, entry.model || next.model),
        imageConfigured: entry.configured,
        apiKey: "",
      }
    } else {
      next = {
        ...next,
        videoProvider: entry.protocol,
        videoBaseUrl: entry.baseUrl,
        videoModel: compatibleProviderModel("video", entry.protocol, entry.model || next.videoModel),
        videoConfigured: entry.configured,
        videoApiKey: "",
      }
    }
  }
  return next
}

function compatibleProviderModel(slot: ApiConfigMode, protocol: ProviderProtocol, model: string): string {
  const trimmed = model.trim()
  const googleDefault = getProviderPresetsForSlot(slot).find((preset) => preset.id === "google-vertex")?.model ?? ""
  if (protocol === "vertex-express") {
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
        (value.protocol === "openai-compatible" || value.protocol === "anthropic" || value.protocol === "vertex-express") &&
        typeof value.baseUrl === "string" &&
        typeof value.model === "string" &&
        typeof value.configured === "boolean"
      )
    })
  } catch {
    return []
  }
}

export function CanvasApiConfigDialog() {
  const agentEnabled = CANVAS_AGENT_ENABLED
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
  const metadataRequestIdRef = useRef(0)

  const syncServerMetadata = useCallback(async (currentConfig = readApiConfigFromSession()) => {
    const requestId = ++metadataRequestIdRef.current
    const metadata = await fetchServerMetadata()
    if (requestId !== metadataRequestIdRef.current) return
    const nextConfig = applyServerMetadata(currentConfig, metadata)
    saveApiConfigToSession(nextConfig)
    setApiConfig(nextConfig)
    setDraftConfig(nextConfig)
  }, [])

  useEffect(() => {
    void syncServerMetadata()
    return () => {
      metadataRequestIdRef.current += 1
    }
  }, [syncServerMetadata])

  const updateDraftConfig = (key: keyof ApiConfig, value: string) => {
    setConfigMessage("")
    setConfigIssues([])
    setDraftConfig((current) => ({ ...current, [key]: value }))
  }

  useEffect(() => {
    const handleOpenApiConfig = () => {
      const currentConfig = readApiConfigFromSession()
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

  const saveConfig = async () => {
    metadataRequestIdRef.current += 1
    const activeMode = API_CONFIG_MODES[configMode]
    const trimmedBaseUrl = draftConfig[activeMode.baseUrlKey].trim()
    const validation = validateApiConfigDraft({
      slot: configMode,
      protocol: draftConfig[activeMode.providerKey] as ProviderProtocol,
      baseUrl: trimmedBaseUrl,
      model: draftConfig[activeMode.modelKey],
      apiKey: draftConfig[activeMode.apiKeyKey],
      serverManaged: apiConfig[activeMode.configuredKey] === true,
    })
    setConfigIssues(validation.issues)
    if (!validation.canSave) {
      setConfigMessage("配置还不完整，请先处理下面标出的问题。")
      return
    }
    const normalizedDraft =
      configMode === "image"
        ? { ...draftConfig, model: normalizeImageModelName(draftConfig.model) }
        : draftConfig
    const response = await fetch("/api/provider-config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slot: configMode,
        protocol: normalizedDraft[activeMode.providerKey],
        baseUrl: trimmedBaseUrl,
        model: normalizedDraft[activeMode.modelKey].trim(),
        secret: normalizedDraft[activeMode.apiKeyKey].trim(),
      }),
    })
    const metadata = (await response.json().catch(() => null)) as
      | ServerProviderMetadata
      | { error?: unknown }
      | null
    if (!response.ok) {
      setConfigMessage(
        metadata && "error" in metadata && typeof metadata.error === "string"
          ? metadata.error
          : "配置保存失败"
      )
      return
    }
    if (!metadata || !("slot" in metadata)) {
      setConfigMessage("配置服务返回了无法识别的数据")
      return
    }
    const nextConfig = applyServerMetadata(normalizedDraft, [metadata])
    saveApiConfigToSession(nextConfig)
    saveModelCatalogToSession(draftCatalog)
    setApiConfig(nextConfig)
    setDraftConfig(nextConfig)
    setConfigMessage("保存成功 ✔ 可继续拉取模型或确认分类")
  }

  const removeApiConfig = async () => {
    metadataRequestIdRef.current += 1
    const response = await fetch(`/api/provider-config?slot=${configMode}`, {
      method: "DELETE",
    })
    if (!response.ok) {
      setConfigMessage("清除服务端配置失败")
      return
    }
    const metadata = (await response.json().catch(() => null)) as ServerProviderMetadata | null
    if (!metadata || metadata.slot !== configMode) {
      setConfigMessage("配置服务返回了无法识别的数据")
      return
    }
    const nextConfig = applyServerMetadata(apiConfig, [metadata])
    saveApiConfigToSession(nextConfig)
    setApiConfig(nextConfig)
    setDraftConfig(nextConfig)
    setConfigMessage(metadata.configured ? "该配置由环境变量管理，需要修改环境变量并重启应用。" : "")
  }

  const isImageApiReady = apiConfig.imageConfigured
  const isVideoApiReady = apiConfig.videoConfigured
  const isTextApiReady = apiConfig.textConfigured
  const isActiveApiReady =
    configMode === "text"
      ? isTextApiReady
      : configMode === "image"
        ? isImageApiReady
        : isVideoApiReady
  const activeMode = API_CONFIG_MODES[configMode]
  const activeProvider = draftConfig[activeMode.providerKey] as ProviderProtocol
  const providerPresets = getProviderPresetsForSlot(configMode)
  const activePresetId = findProviderPresetId(configMode, activeProvider, draftConfig[activeMode.baseUrlKey])
  const activeConfigured = apiConfig[activeMode.configuredKey] === true
  const saveSucceeded = configMessage.startsWith("保存成功")
  const activeBaseUrl = draftConfig[activeMode.baseUrlKey]
  const normalizedActiveBaseUrl = normalizeModelCatalogBaseUrl(activeBaseUrl)
  const providerCatalog = draftCatalog.filter(
    (entry) => normalizeModelCatalogBaseUrl(entry.baseUrl) === normalizedActiveBaseUrl
  )
  const normalizedCatalogQuery = modelCatalogQuery.trim().toLowerCase()
  const filteredProviderCatalog = providerCatalog
    .filter((entry) => !normalizedCatalogQuery || entry.id.toLowerCase().includes(normalizedCatalogQuery))
    .slice(0, MAX_VISIBLE_CATALOG_MODELS)
  const confirmedActiveModels = listCatalogModels(draftCatalog, {
    baseUrl: activeBaseUrl,
    modality: configMode,
  })

  const applyProviderPreset = (presetId: string) => {
    const preset = providerPresets.find((entry) => entry.id === presetId)
    if (!preset) return
    setConfigMessage("")
    setDraftConfig((current) => ({
      ...current,
      [activeMode.providerKey]: preset.protocol,
      [activeMode.baseUrlKey]: preset.baseUrl,
      [activeMode.modelKey]: preset.model,
    }))
  }
  const videoPresetIdByProvider = {
    "google-vertex": "google-vertex",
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
      const configureResponse = await fetch("/api/provider-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slot: configMode,
          protocol: activeProvider,
          baseUrl: activeBaseUrl.trim(),
          model: draftConfig[activeMode.modelKey].trim(),
          secret: draftConfig[activeMode.apiKeyKey].trim(),
        }),
      })
      const configured = (await configureResponse.json().catch(() => null)) as
        | ServerProviderMetadata
        | { error?: unknown }
        | null
      if (!configureResponse.ok) {
        throw new Error(
          configured && "error" in configured && typeof configured.error === "string"
            ? configured.error
            : "模型服务配置失败"
        )
      }
      if (!configured || !("slot" in configured)) {
        throw new Error("配置服务返回了无法识别的数据")
      }
      const publicConfig = applyServerMetadata(draftConfig, [configured])
      saveApiConfigToSession(publicConfig)
      setApiConfig(publicConfig)
      setDraftConfig(publicConfig)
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
        catalog: draftCatalog,
        baseUrl: activeBaseUrl,
        modelIds: payload.models as string[],
        trustedModelIds: payload.discovery === "manual" ? payload.models as string[] : [],
      })
      setDraftCatalog(nextCatalog)
      saveModelCatalogToSession(nextCatalog)
      setModelCatalogQuery("")
      setModelCatalogMessage(
        payload.models.length > 0
          ? payload.discovery === "manual"
            ? `已载入 ${payload.models.length} 个服务端模型建议；已按已知能力自动确认，仍可手动调整分类。`
            : `已拉取 ${payload.models.length} 个模型；名称分类仅是推测，请确认后使用。`
          : "接口返回了空模型清单。"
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
      baseUrl: entry.baseUrl,
      id: entry.id,
      modalities: entry.modalities,
      confirmed: true,
    })
    setDraftCatalog(nextCatalog)
    saveModelCatalogToSession(nextCatalog)
  }

  const setDefaultModel = (entry: ModelCatalogEntry) => {
    if (!entry.modalities.includes(configMode)) return
    updateDraftConfig(activeMode.modelKey, entry.id)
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
            className="canvas-modal-surface flex h-[min(700px,calc(100vh-2rem))] w-full max-w-xl flex-col overflow-hidden rounded-2xl"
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
                      <p className="mt-1 text-xs text-muted-foreground">Agent 推理、图片和视频分别读取这里</p>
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

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>服务商 / 接口协议</Label>
                  <DarkSelect
                    ariaLabel="服务商 / 接口协议"
                    value={activePresetId}
                    options={providerPresets.map((preset) => ({ value: preset.id, label: preset.label, description: preset.description }))}
                    onChange={applyProviderPreset}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Vertex Express 使用 aiplatform.googleapis.com，不会再错误追加 /models。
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
                        <p>勾选模型能力，再确认分类。已确认模型才会进入对应节点的模型下拉；“设为默认”只修改当前类型的默认模型，不会替其他厂商连接，也不会放行未确认分类。</p>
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
                      <div className="api-model-catalog__row" key={`${entry.baseUrl}:${entry.id}`}>
                        <button
                          type="button"
                          className="api-model-catalog__model"
                          aria-label={`设为默认模型 ${entry.id}`}
                          title={entry.modalities.includes(configMode) ? "设为当前类型的默认模型" : "先勾选当前类型"}
                          disabled={!entry.modalities.includes(configMode)}
                          onClick={() => setDefaultModel(entry)}
                        >
                          {entry.id}
                        </button>
                        <span className={`api-model-catalog__status ${entry.confirmed ? "is-confirmed" : ""}`}>
                          {entry.confirmed ? "已确认" : "名称推测"}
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
                          {entry.confirmed ? "已确认" : "确认分类"}
                        </Button>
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
                Key 不写入 localStorage、sessionStorage、画布或备份；界面保存只发送到本机服务内存，服务重启后失效。若要求 Key 从不经过浏览器，请使用 LHY_PROVIDER_*_SECRET 环境变量。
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

            <div className="flex shrink-0 justify-end gap-2 border-t px-5 py-4">
              {isActiveApiReady ? (
                <Button type="button" variant="ghost" className="mr-auto rounded-xl" onClick={() => void removeApiConfig()}>
                  清除服务端配置
                </Button>
              ) : null}
              <Button type="button" variant="outline" className="rounded-xl" onClick={() => setIsConfigOpen(false)}>
                取消
              </Button>
              <Button type="submit" className="rounded-xl" aria-label={saveSucceeded ? "保存成功" : "保存配置"}>
                {saveSucceeded ? <><Check className="size-3.5" />保存成功</> : "保存配置"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}
