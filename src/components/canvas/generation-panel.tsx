import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { BorderBeam } from "border-beam"
import {
  ArrowUp,
  LoaderCircle,
  Maximize2,
  Sparkles,
  X,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { DarkSelect, type DarkSelectOption } from "@/components/ui/dark-select"
import { Textarea } from "@/components/ui/textarea"
import { ComposerSourceChips } from "./composer-source-chips"
import { ComposerToolChips } from "./composer-tool-chips"
import { API_CONFIG_CHANGED_EVENT, readApiConfigFromSession } from "@/lib/canvas/api-config"
import { describeRequestScale } from "@/lib/canvas/request-scale"
import {
  buildComposerSources,
  type ComposerTextSource,
} from "@/lib/canvas/composer-sources"
import { buildComposerTools, type ComposerToolId } from "@/lib/canvas/composer-tools"
import type { CanvasDataState } from "@/lib/canvas/data-graph"
import {
  UPSTREAM_MISSING_MESSAGE,
  resolveGenerationGate,
} from "@/lib/canvas/generation-readiness"
import {
  DEFAULT_IMAGE_GENERATION_SETTINGS,
  normalizeImageGenerationSettings,
  type ImageGenerationSettings,
} from "@/lib/canvas/image-generation-settings"
import { resolveModelCapabilities } from "@/lib/canvas/model-capabilities"
import type { CanvasSelection, GenerationStatus, ReferenceImage } from "@/lib/canvas/types"
import { ImageGenerationSettings as ImageGenerationSettingsControl } from "./image-generation-settings"

const MAX_REFERENCE_IMAGES = 20
const VIDEO_RESOLUTIONS = ["480p", "720p", "1080p", "4K"] as const
const MAX_MODEL_LABEL_LENGTH = 8

export type VideoResolution = (typeof VIDEO_RESOLUTIONS)[number]

const truncateModelLabel = (label: string) => {
  const characters = Array.from(label)
  if (characters.length <= MAX_MODEL_LABEL_LENGTH) return label
  return `${characters.slice(0, MAX_MODEL_LABEL_LENGTH - 1).join("")}…`
}

function modelCapabilityDescription(modelId: string, isVideoMode: boolean) {
  const info = resolveModelCapabilities(modelId)
  const capabilities = [...info.capabilities]
  // The OpenAI image family is a confirmed image-model family in the local
  // model directory, while the capability catalog intentionally stays narrow.
  if (!capabilities.length && /(?:^|\/)gpt(?:-[\d.]+)?-image(?:-|$)/i.test(modelId)) {
    capabilities.push("text-to-image", "image-editing")
  }
  const labels = isVideoMode
    ? ([
        ["text-to-video", "视频生成"],
        ["image-to-video", "图片转视频"],
        ["subject-reference", "主体参考"],
        ["style-reference", "风格参考"],
      ] as const)
    : ([
        ["text-to-image", "图片生成"],
        ["image-editing", "图片编辑"],
      ] as const)
  const description = labels
    .filter(([capability]) => capabilities.includes(capability))
    .map(([, label]) => label)
    .join(" · ")
  return description || (isVideoMode ? "视频模型" : "图片模型")
}

type GenerationPanelProps = {
  selection: CanvasSelection | null
  x?: number
  y?: number
  width?: number
  mode?: "image" | "video"
  prompt: string
  status: GenerationStatus
  statusDetail: string
  referenceImages: ReferenceImage[]
  lockedReferenceImages?: ReferenceImage[]
  /** Upstream text/script nodes wired into this node; shown as numbered chips. */
  linkedTextSources?: readonly ComposerTextSource[]
  /** True when this node already holds a generated result to mark on. */
  hasResult?: boolean
  hasResolvedPrompt?: boolean
  dataState?: CanvasDataState
  /** Upstream nodes connected but not generated yet. Warns; never blocks. */
  pendingReferenceCount?: number
  /** Set when the chosen model cannot use the attached references. Warns only. */
  referenceWarning?: string
  videoDurationSeconds?: number
  videoResolution?: VideoResolution
  modelId?: string
  availableModels?: readonly string[]
  imageGenerationSettings?: Partial<ImageGenerationSettings>
  onPromptChange: (value: string) => void
  onReferenceImagesChange: (images: ReferenceImage[]) => void
  onVideoDurationChange?: (value: number) => void
  onVideoResolutionChange?: (value: VideoResolution) => void
  onModelChange?: (value: string) => void
  onImageGenerationSettingsChange?: (value: ImageGenerationSettings) => void
  /** Opens the marking flow; omitted when the host cannot start one. */
  onAnnotate?: () => void
  onFill: () => void
}

function CutoutServiceIcon({ className, filled }: { className?: string; filled: boolean }) {
  return (
    <svg className={className} width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M24 0v24H0V0zM12.594 23.258l-.012.002-.071.035-.02.004-.014-.004-.071-.036c-.01-.003-.019 0-.024.006l-.004.01-.017.428.005.02.01.013.104.074.015.004.012-.004.104-.074.012-.016.004-.017-.017-.427c-.002-.01-.009-.017-.016-.018m.264-.113-.014.002-.184.093-.01.01-.003.011.018.43.005.012.008.008.201.092c.012.004.023 0 .029-.008l.004-.014-.034-.614c-.003-.012-.01-.02-.02-.022m-.715.002a.023.023 0 0 0-.027.006l-.006.014-.034.614c0 .012.007.02.017.024l.015-.002.201-.093.01-.008.003-.011.018-.43-.003-.012-.01-.01z"
      />
      <path
        fill="currentColor"
        d={
          filled
            ? "M20 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6a1 1 0 1 1 2 0v2.1l4.995-4.994a1.25 1.25 0 0 1 1.768 0l4.065 4.066 1.238-1.238a1.25 1.25 0 0 1 1.768 0L20 15.101V5h-8a1 1 0 1 1 0-2zM5 2a1 1 0 0 1 .898.56l.048.117.13.378a3 3 0 0 0 1.684 1.8l.185.07.378.129a1 1 0 0 1 .117 1.844l-.117.048-.378.13a3 3 0 0 0-1.8 1.684l-.07.185-.129.378a1 1 0 0 1-1.844.117l-.048-.117-.13-.378a3 3 0 0 0-1.684-1.8l-.185-.07-.378-.129a1 1 0 0 1-.117-1.844l.117-.048.378-.13a3 3 0 0 0 1.8-1.684l.07-.185.129-.378A1 1 0 0 1 5 2m10.5 5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3"
            : "M20 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6a1 1 0 1 1 2 0v2.1l4.995-4.994a1.25 1.25 0 0 1 1.768 0l4.065 4.066 1.238-1.238a1.25 1.25 0 0 1 1.768 0L20 15.101V5h-8a1 1 0 1 1 0-2zM9.879 12.05 4 17.93V19h16v-1.071l-3.05-3.05-.707.707.207.207a1 1 0 0 1-1.414 1.414zM5 2a1 1 0 0 1 .898.56l.048.117.13.378a3 3 0 0 0 1.684 1.8l.185.07.378.129a1 1 0 0 1 .117 1.844l-.117.048-.378.13a3 3 0 0 0-1.8 1.684l-.07.185-.129.378a1 1 0 0 1-1.844.117l-.048-.117-.13-.378a3 3 0 0 0-1.684-1.8l-.185-.07-.378-.129a1 1 0 0 1-.117-1.844l.117-.048.378-.13a3 3 0 0 0 1.8-1.684l.07-.185.129-.378A1 1 0 0 1 5 2m10.5 5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3M5 5.196A5.004 5.004 0 0 1 4.196 6c.298.236.568.506.804.804.236-.298.506-.568.804-.804A5.004 5.004 0 0 1 5 5.196"
        }
      />
    </svg>
  )
}

export function GenerationPanel({
  selection,
  x,
  y,
  width,
  mode = "image",
  prompt,
  status,
  statusDetail,
  referenceImages,
  lockedReferenceImages = [],
  linkedTextSources = [],
  hasResult = false,
  hasResolvedPrompt = false,
  dataState = "fresh",
  pendingReferenceCount = 0,
  referenceWarning,
  videoDurationSeconds = 4,
  videoResolution = "720p",
  modelId,
  availableModels = [],
  imageGenerationSettings,
  onPromptChange,
  onReferenceImagesChange,
  onVideoDurationChange,
  onVideoResolutionChange,
  onModelChange,
  onImageGenerationSettingsChange,
  onAnnotate,
  onFill,
}: GenerationPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null)
  const [isPromptExpanded, setIsPromptExpanded] = useState(false)
  const [modelLabel, setModelLabel] = useState("本地生图")
  const generationSettings = normalizeImageGenerationSettings({ ...DEFAULT_IMAGE_GENERATION_SETTINGS, ...imageGenerationSettings })
  const [cutoutService, setCutoutService] = useState<{
    running: boolean
    managed: boolean
    url: string
    message?: string
    error?: string
  } | null>(null)
  const [isCutoutServiceBusy, setIsCutoutServiceBusy] = useState(false)
  const isBusy = status === "generating" || status === "editing"
  const selectedHolder = selection?.kind === "holder"
  const isVideoMode = mode === "video"

  // What pressing generate will actually ask for. Everything it needs is
  // already in the panel, so it stays derived rather than passed in.
  const requestScale = useMemo(() => {
    const referenceCount = referenceImages.length + (lockedReferenceImages?.length ?? 0)
    return isVideoMode
      ? describeRequestScale({
          mode: "video",
          durationSeconds: videoDurationSeconds,
          resolution: videoResolution,
          referenceCount,
        })
      : describeRequestScale({
          mode: "image",
          count: generationSettings.count,
          resolution: generationSettings.resolution,
          quality: generationSettings.quality,
          referenceCount,
        })
  }, [
    generationSettings.count,
    generationSettings.quality,
    generationSettings.resolution,
    isVideoMode,
    lockedReferenceImages,
    referenceImages.length,
    videoDurationSeconds,
    videoResolution,
  ])
  const showVideoStatus = isVideoMode && Boolean(statusDetail) && status !== "error"
  const activeModel = modelId?.trim() || modelLabel
  const modelChoices = [...new Set([activeModel, ...availableModels.map((model) => model.trim())])].filter(Boolean)
  const modelOptions: readonly DarkSelectOption[] = modelChoices.map((model) => ({
    value: model,
    label: model,
    description: modelCapabilityDescription(model, isVideoMode),
  }))
  const footerLabel = showVideoStatus ? statusDetail : truncateModelLabel(activeModel)
  const composerSources = buildComposerSources({
    linkedText: linkedTextSources,
    linkedMedia: lockedReferenceImages,
    uploads: referenceImages,
  })
  const composerTools = buildComposerTools({
    slot: isVideoMode ? "video" : "image",
    modelId: activeModel,
    hasResult,
  })
  const serviceText = cutoutService?.running ? "抠图已启用" : "抠图未启动"
  const canSubmit =
    Boolean(selectedHolder || isVideoMode) &&
    resolveGenerationGate({
      nodeDataState: dataState,
      hasUsablePrompt: Boolean(prompt.trim() || hasResolvedPrompt),
      isBusy,
    }).allowed

  useEffect(() => {
    if (!isPromptExpanded) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      setIsPromptExpanded(false)
      queueMicrotask(() => promptInputRef.current?.focus())
    }
    document.addEventListener("keydown", closeOnEscape)
    return () => document.removeEventListener("keydown", closeOnEscape)
  }, [isPromptExpanded])

  const readReferenceFile = (file: File) =>
    new Promise<ReferenceImage>((resolve, reject) => {
      const mediaType = file.type.startsWith("video/") ? "video" : "image"
      const reader = new FileReader()
      reader.onload = () => {
        if (typeof reader.result !== "string") {
          reject(new Error("参考素材读取失败"))
          return
        }

        resolve({
          id: globalThis.crypto.randomUUID(),
          name: file.name,
          src: reader.result,
          mediaType,
          mimeType: file.type,
        })
      }
      reader.onerror = () => reject(reader.error ?? new Error("参考素材读取失败"))
      reader.readAsDataURL(file)
    })

  useEffect(() => {
    const syncApiMode = () => {
      const config = readApiConfigFromSession()
      if (isVideoMode) {
        setModelLabel(config.videoBaseUrl.trim() && config.videoConfigured ? config.videoModel : "视频未配置")
        return
      }
      setModelLabel(config.baseUrl.trim() && config.imageConfigured ? config.model : "本地生图")
    }

    syncApiMode()
    window.addEventListener(API_CONFIG_CHANGED_EVENT, syncApiMode)
    return () => window.removeEventListener(API_CONFIG_CHANGED_EVENT, syncApiMode)
  }, [isVideoMode])

  const syncCutoutService = useCallback(async () => {
    const response = await fetch("/api/cutout/service")
    const payload = (await response.json().catch(() => null)) as typeof cutoutService
    setCutoutService(payload)
  }, [])

  useEffect(() => {
    const initial = window.setTimeout(() => void syncCutoutService(), 0)
    const interval = window.setInterval(() => void syncCutoutService(), 5000)
    return () => {
      window.clearTimeout(initial)
      window.clearInterval(interval)
    }
  }, [syncCutoutService])

  const toggleCutoutService = async () => {
    setIsCutoutServiceBusy(true)
    try {
      const response = await fetch("/api/cutout/service", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: cutoutService?.running ? "stop" : "start" }),
      })
      const payload = (await response.json().catch(() => null)) as typeof cutoutService
      setCutoutService(
        response.ok
          ? payload
          : {
              running: false,
              managed: false,
              url: cutoutService?.url ?? "",
              error: payload?.error ?? "抠图服务操作失败",
            }
      )
    } finally {
      setIsCutoutServiceBusy(false)
      window.setTimeout(() => void syncCutoutService(), 1200)
    }
  }

  const handleReferenceFiles = async (files: FileList | null) => {
    if (!files?.length) return

    const availableSlots = Math.max(0, MAX_REFERENCE_IMAGES - referenceImages.length - lockedReferenceImages.length)
    if (availableSlots === 0) return

    const acceptedPrefix = isVideoMode ? /^(image|video)\// : /^image\//
    const nextFiles = Array.from(files)
      .filter((file) => acceptedPrefix.test(file.type))
      .slice(0, availableSlots)
    const nextImages = await Promise.all(nextFiles.map(readReferenceFile))
    onReferenceImagesChange([...referenceImages, ...nextImages].slice(0, MAX_REFERENCE_IMAGES))
  }

  const removeReferenceImage = (id: string) => {
    onReferenceImagesChange(referenceImages.filter((image) => image.id !== id))
  }

  const runComposerTool = (id: ComposerToolId) => {
    if (id === "annotate") {
      onAnnotate?.()
      return
    }
    if (id === "reference") fileInputRef.current?.click()
  }

  const renderComposer = () => (
    <BorderBeam
      size="md"
      colorVariant="colorful"
      strength={0.67}
      borderRadius={30}
      className="generation-panel-composer-beam"
    >
      <div className="generation-panel-composer generation-panel-composer--floating">
        <input
          ref={fileInputRef}
          type="file"
          accept={isVideoMode ? "image/*,video/*" : "image/*"}
          multiple
          className="hidden"
          onChange={(event) => {
            void handleReferenceFiles(event.target.files)
            event.target.value = ""
          }}
        />
        <ComposerToolChips tools={composerTools} onSelect={runComposerTool} />
        <ComposerSourceChips sources={composerSources} onRemove={removeReferenceImage} />
        <div className="generation-panel-prompt-wrap">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="generation-panel-expand-button"
            aria-label="放大 Prompt 输入框"
            title="放大输入"
            onClick={() => setIsPromptExpanded(true)}
          >
            <Maximize2 className="size-3.5" />
          </Button>
          <Textarea
            ref={promptInputRef}
            id="generation-prompt-floating"
            aria-label={isVideoMode ? "视频 Prompt" : "图片 Prompt"}
            value={prompt}
            onChange={(event) => onPromptChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              if (canSubmit) onFill()
            }}
            placeholder={isVideoMode ? "描述图片要如何运动，Enter 发送" : "输入生成或修改指令，Enter 发送"}
            className="generation-panel-prompt field-sizing-fixed"
          />
          {!selectedHolder && !isVideoMode && (
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              先点击“新建生图节点”，并保持该节点处于选中状态。
            </p>
          )}
          {statusDetail && status !== "error" && !isVideoMode && (
            <p className="generation-panel-status-message bg-muted text-muted-foreground">{statusDetail}</p>
          )}
          {dataState === "missing" ? (
            <p
              className="generation-panel-status-message is-missing"
              role="status"
              aria-label={UPSTREAM_MISSING_MESSAGE}
            >
              {UPSTREAM_MISSING_MESSAGE}
            </p>
          ) : (
            <>
              {pendingReferenceCount > 0 ? (
                <p
                  className="generation-panel-status-message is-pending"
                  role="status"
                  aria-label={`${pendingReferenceCount} 个上游节点尚未生成，将不带这些引用生成`}
                >
                  {pendingReferenceCount} 个上游节点尚未生成，将不带这些引用生成
                </p>
              ) : null}
              {referenceWarning ? (
                <p
                  className="generation-panel-status-message is-pending"
                  role="status"
                  aria-label={referenceWarning}
                >
                  {referenceWarning}
                </p>
              ) : null}
              <p
                className="generation-panel-status-message is-scale"
                role="status"
                aria-label={`本次请求规模：${requestScale.summary}`}
              >
                {requestScale.summary}
              </p>
              {requestScale.notice ? (
                <p
                  className="generation-panel-status-message is-pending"
                  role="status"
                  aria-label={requestScale.notice}
                >
                  {requestScale.notice}
                </p>
              ) : null}
            </>
          )}
        </div>

        {isVideoMode && (
          <div className="generation-panel-video-options" aria-label="视频生成参数">
            <label className="generation-panel-video-duration">
              <span>时长</span>
              <input
                type="number"
                min={4}
                max={15}
                value={videoDurationSeconds}
                onChange={(event) => {
                  const nextValue = Number(event.target.value)
                  if (!Number.isFinite(nextValue)) return
                  onVideoDurationChange?.(Math.min(15, Math.max(4, Math.round(nextValue))))
                }}
              />
              <span>秒</span>
            </label>
            <div className="generation-panel-video-resolution" role="group" aria-label="清晰度">
              {VIDEO_RESOLUTIONS.map((resolution) => (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  key={resolution}
                  className={resolution === videoResolution ? "is-active" : ""}
                  onClick={() => onVideoResolutionChange?.(resolution)}
                >
                  {resolution}
                </Button>
              ))}
            </div>
          </div>
        )}

        <div className="generation-panel-footer">
          <div
            className="generation-panel-bottom-item generation-panel-model-item font-medium"
            title={showVideoStatus ? statusDetail : activeModel}
          >
            <Sparkles className="size-3.5" />
            {showVideoStatus ? (
              <span>{footerLabel}</span>
            ) : (
              <>
                <DarkSelect
                  ariaLabel="节点模型"
                  value={activeModel}
                  options={modelOptions}
                  showTriggerDescription={false}
                  placement="up"
                  disabled={isBusy || !onModelChange}
                  onChange={(nextModel) => onModelChange?.(nextModel)}
                />
              </>
            )}
          </div>
          {!isVideoMode && (
            <ImageGenerationSettingsControl
              value={generationSettings}
              disabled={isBusy}
              onChange={(next) => {
                onImageGenerationSettingsChange?.(next)
              }}
            />
          )}
          {!isVideoMode && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="generation-panel-cutout-button"
              disabled={isCutoutServiceBusy}
              onClick={() => void toggleCutoutService()}
              title={cutoutService?.url ? `${serviceText} · ${cutoutService.url}` : serviceText}
              aria-label={serviceText}
            >
              {isCutoutServiceBusy ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <CutoutServiceIcon className="size-4" filled={Boolean(cutoutService?.running)} />
              )}
            </Button>
          )}
          <Button
            type="button"
            size="icon"
            className="generation-panel-send-button"
            onClick={onFill}
            disabled={!canSubmit}
            aria-label={isVideoMode ? "生成视频" : "生成图片"}
          >
            {status === "generating" ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <ArrowUp className="size-4" />
            )}
          </Button>
        </div>
      </div>
    </BorderBeam>
  )

  const floatingStyle: CSSProperties | undefined =
    typeof x === "number" && typeof y === "number"
      ? {
          position: "absolute",
          zIndex: 40,
          left: x,
          top: y,
          width: width ?? 640,
          maxWidth: "calc(100% - 2rem)",
        }
      : undefined

  if (!floatingStyle) return null

  const expandedPrompt = isPromptExpanded && typeof document !== "undefined"
    ? createPortal(
        <div className="canvas-editor-overlay" role="dialog" aria-modal="true" aria-label="放大 Prompt 输入框">
          <section className="canvas-editor-overlay__surface">
            <header>
              <strong>{isVideoMode ? "视频 Prompt" : "图片 Prompt"}</strong>
              <button
                type="button"
                aria-label="关闭放大 Prompt 输入框"
                onClick={() => {
                  setIsPromptExpanded(false)
                  queueMicrotask(() => promptInputRef.current?.focus())
                }}
              >
                <X size={18} />
              </button>
            </header>
            <textarea
              autoFocus
              aria-label="放大 Prompt"
              value={prompt}
              placeholder={isVideoMode ? "描述图片要如何运动" : "输入生成或修改指令"}
              onChange={(event) => onPromptChange(event.currentTarget.value)}
            />
          </section>
        </div>,
        document.body
      )
    : null

  return (
    <>
      <aside
        className="generation-panel-floating"
        style={floatingStyle}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {renderComposer()}
      </aside>
      {expandedPrompt}
    </>
  )
}
