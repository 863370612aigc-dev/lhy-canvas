"use client"

import dynamic from "next/dynamic"
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { Image01Icon, ImageDownloadIcon, Video01Icon } from "@hugeicons/core-free-icons"
import type { OrbState } from "thinking-orbs"
import {
  AssetRecordType,
  createShapesForAssets,
  createShapeId,
  Editor,
  FrameShapeUtil,
  Group2d,
  HTMLContainer,
  ImageShapeUtil,
  parseTldrawJsonFile,
  Rectangle2d,
  SnapIndicatorOverlayUtil,
  TLDOCUMENT_ID,
  Tldraw,
  type TLAsset,
  TLAssetId,
  TLFrameShape,
  TLImageShape,
  type TLSnapIndicatorOverlay,
  TLShape,
  TLShapeId,
  TLVideoShape,
  useValue,
  VideoShapeUtil,
} from "tldraw"
import { LoaderCircle, Plus, Scissors, Sparkles } from "lucide-react"

import { Button } from "@/components/ui/button"
import { CanvasGenerationStatusOverlay } from "@/components/canvas/canvas-generation-status-overlay"
import { CANVAS_NODE_INTERACTIVE_SELECTOR } from "@/components/canvas/canvas-node-shell"
import {
  CanvasBackupDialog,
  createCanvasBackupDialogOperations,
  type CanvasBackupDialogOperations,
} from "@/components/canvas/canvas-backup-dialog"
import { CanvasRecoveryGate } from "@/components/canvas/canvas-recovery-gate"
import { CanvasAddNodeMenu } from "@/components/canvas/canvas-add-node-menu"
import { CanvasAgentReopenHandle } from "@/components/canvas/canvas-agent-reopen-handle"
import {
  buildAddNodeMenuGroups,
  shouldOpenAddNodeMenu,
  type AddNodeMenuItemId,
} from "@/lib/canvas/add-node-menu"
import { CanvasIdleDotGrid } from "@/components/canvas/canvas-idle-dot-grid"
import { CanvasConnectorMenu } from "@/components/canvas/canvas-connector-menu"
import { connectorMenuTargetKind, type ConnectorMenuItemId } from "@/lib/canvas/connector-menu"
import type { ComposerTextSource } from "@/lib/canvas/composer-sources"
import {
  buildTextIterationContext,
  completeTextIterationMeta,
  getPendingTextComposerPrompt,
} from "@/lib/canvas/text-node-iteration"
import { CanvasMediaNodeOverlay } from "@/components/canvas/canvas-media-node-chrome"
import { AgentPromptCard } from "@/components/canvas/agent-prompt-card"
import { ScriptNodeCard } from "@/components/canvas/script-node-card"
import { TextNodeCard } from "@/components/canvas/text-node-card"
import { TldrawProjectMenu } from "@/components/canvas/tldraw-project-menu"
import { CanvasProjectProvider } from "@/components/canvas/canvas-project-context"
import {
  CanvasNodeLinkLayer,
  type CanvasNodeLink,
} from "@/components/canvas/canvas-node-link-layer"
import {
  CanvasMainToolbar,
  CanvasMainToolbarContext,
  CanvasQuickActions,
} from "@/components/canvas/canvas-main-toolbar"
import { CanvasSizeFloatingBar } from "@/components/canvas/canvas-size-floating-bar"
import {
  CanvasSlicingOverlay,
  type CanvasSlicingPhase,
} from "@/components/canvas-slicing/canvas-slicing-overlay"
import { CanvasApiConfigDialog } from "@/components/canvas/canvas-toolbar"
import { CodexTaskPanel, type ResolvedCodexCanvasContext } from "@/components/canvas/codex-task-panel"
import { GenerationPanel, type VideoResolution } from "@/components/canvas/generation-panel"
import {
  TextNodeComposer,
  type TextNodeComposerStatus,
} from "@/components/canvas/text-node-composer"
import {
  CanvasRecoveryPendingError,
  canvasCommandBridge,
} from "@/lib/canvas-agent/canvas-commands/bridge"
import type {
  AgentCanvasCommandAcknowledgement,
  AgentCanvasCommandBatch,
} from "@/lib/canvas-agent/canvas-commands/schema"
import {
  parseSafe3dPreviewSpec,
  safe3dPreviewSpecSchema,
} from "@/lib/canvas-3d/preview-schema"
import { parseProcedural3dModelSpec } from "@/lib/canvas-3d/model-schema"
import type { AgentTask } from "@/lib/canvas-agent/task-schema"
import { buildCanvasContextSnapshot } from "@/lib/canvas-agent/context/build-context"
import type {
  CanvasContextInputMedia,
  CanvasContextInputNode,
  CanvasContextScope,
  CanvasContextSnapshot,
} from "@/lib/canvas-agent/context/schema"
import {
  buildAnnotationFeedbackItems,
  isCanvasAnnotationShape,
  validateSameAnnotationTarget,
  type AnnotationFeedbackItem,
  type ResolvedAnnotation,
} from "@/lib/canvas/annotations"
import {
  CanvasDataGraphError,
  computeCanvasDataNodeRevision,
  connectCanvasDataNodes,
  getCanvasDataPorts,
  markCanvasDownstreamStale,
  parseCanvasDataInputs,
  readCanvasDataState,
  reconcileCanvasDataGraphState,
  refreshCanvasDataNode,
  removeCanvasDataInput,
  withCanvasDataGraphMeta,
  type CanvasDataEdge,
  type CanvasDataGraphNode,
  type CanvasDataNodeKind,
  type CanvasDataState,
  type CanvasDataType,
} from "@/lib/canvas/data-graph"
import {
  resolveCanvasMediaTransfer,
  resolveCanvasPromptTransfer,
  type CanvasMediaKind,
  type CanvasMediaTransfer,
  type CanvasMediaTransferInput,
  type CanvasTextTransferInput,
} from "@/lib/canvas/data-transfer"
import {
  API_CONFIG_CHANGED_EVENT,
  readApiConfigFromSession,
} from "@/lib/canvas/api-config"
import { expandBounds, findClearPlacement, intersects, normalizeBounds } from "@/lib/canvas/geometry"
import {
  resolveAnnotationEditPlan,
  type AnnotationEditIntent,
} from "@/lib/canvas/annotation-edit-plan"
import { resolveCanvasRecoveryPlan } from "@/lib/canvas/canvas-recovery-plan"
import { resolveSelectionPanels } from "@/lib/canvas/selection-panels"
import { readPreferences } from "@/lib/canvas/preferences"
import {
  agentArtifactMeta,
  matchesAgentPromptNode,
  mergeAgentImageVersions,
  resolveAgentBatchStatus,
} from "@/lib/canvas-agent/canvas-commands/apply-rules"
import {
  ASUI_META_VERSION,
  composeHolderMeta,
  resolveAdditionalVersionPlacement,
  resolveVersionPlacement,
  resolveViewportCenteredPlacement,
  resolveWritebackTarget,
} from "@/lib/canvas/generation-writeback"
import { findNonOverlappingNodePlacement } from "@/lib/canvas/node-placement"
import { convertNativeTextShapeToAiTextNode } from "@/lib/canvas/text-node-migration"
import { connectorAttraction } from "@/lib/canvas/connector-motion"
import { installBrowserZoomGuard } from "@/lib/canvas/browser-zoom-guard"
import {
  imageDimensionsForSettings,
  normalizeImageGenerationSettings,
  type ImageGenerationSettings,
  type ImageQuality,
} from "@/lib/canvas/image-generation-settings"
import {
  getWorkflowPresetPlacement,
  getWorkflowPresetSpec,
  resolveWorkflowPresetLink,
  type WorkflowPreset,
} from "@/lib/canvas/workflow-presets"
import {
  planStoryboardVideoExpansion,
  type StoryboardVideoSource,
} from "@/lib/canvas/storyboard-video-plan"
import { resolveScriptSourcePull } from "@/lib/canvas/script-source-pull"
import { planStoryboardImageExpansion } from "@/lib/canvas/storyboard-image-plan"
import { storyboardNodeLabel } from "@/lib/canvas/storyboard-expansion-rules"
import {
  hasUsableCanvasTextPrompt,
  resolveGenerationGate,
} from "@/lib/canvas/generation-readiness"
import { resolveVideoGenerationParameters } from "@/lib/canvas/video-generation-parameters"
import {
  GenerationRequestError,
  classifyThrownGenerationFailure,
  resolveGenerationOutcome,
} from "@/lib/canvas/generation-failure"
import {
  boundedAutoFocusZoom,
  generationPanelScaleForZoom,
  generationPanelWidthForViewport,
  getDockedPanelRevealBounds,
  hasFloatingGenerationPanel,
  placeFloatingPanel,
} from "@/lib/canvas/floating-panel"
import {
  canvasNodeChildAcceptance,
  findNestedCanvasNodeFrameIds,
} from "@/lib/canvas/node-containment"
import {
  fitImportedImageCanvasSize,
  insetCanvasMediaBounds,
} from "@/lib/canvas/media-layout"
import { IMAGE_VERSION_STORAGE_KEY } from "@/lib/canvas/persistence"
import {
  CANVAS_WORKSPACE_CHANGED_EVENT,
  CANVAS_WORKSPACE_PERSISTENCE_ERROR_EVENT,
  notifyCanvasWorkspacePersistenceError,
  persistCanvasDocumentToWorkspace,
  persistCanvasTextToWorkspace,
  persistVideoToWorkspace,
  type CanvasWorkspacePersistenceErrorDetail,
} from "@/lib/canvas/workspace"
import { generatePoster } from "@/lib/canvas/poster-generator"
import { persistImageVersion } from "@/lib/canvas/image-version-persistence"
import {
  captureBrowserCanvas,
  createCanvasBackupApiClient,
  createCurrentCanvasManualBackup,
  executeCanvasRestore,
  persistReadyCanvasWorkspace,
  publishReadyCanvasMirror,
  runGuardedCanvasBoot,
  resumeCanvasRestore,
  loadStoredServerCanvasIntoEmptyBrowser,
  loadStoredServerCanvasWithSafety,
  type CanvasBootState,
  type CapturedBrowserCanvas,
} from "@/lib/canvas/backup-client"
import type { UntouchedCanvasComparison } from "@/lib/canvas-backup/current-state"
import type { RestoreJournal } from "@/lib/canvas-backup/restore-contract"
import {
  VERSION_METADATA_KEY,
  VERSION_METADATA_SCHEMA_VERSION,
} from "@/lib/canvas-backup/schema"
import {
  canonicalizeRuntimeVersions,
  rehydrateRuntimeVersions,
  type CanvasDocument,
} from "@/lib/canvas-backup/version-graph"
import { resolveCanvasSizePreset, type CanvasSizePresetId } from "@/lib/canvas/size-presets"
import { normalizeCanvasSize } from "@/lib/canvas/size"
import { resizeCanvasNodeSize } from "@/lib/canvas/canvas-node-resize"
import { getCanvasSizeBarPosition } from "@/lib/canvas/size-bar-position"
import {
  MODEL_CATALOG_CHANGED_EVENT,
  listCatalogModels,
  readModelCatalogFromSession,
} from "@/lib/canvas/model-catalog"
import { checkReferenceUsage } from "@/lib/canvas/model-capabilities"
import type { MediaNodeActionId } from "@/lib/canvas/media-node-actions"
import {
  collectExportEntries,
  describeExportOutcome,
} from "@/lib/canvas/bulk-export/collect"
import { zipExportEntries } from "@/lib/canvas/bulk-export/archive"
import {
  planBulkExport,
  type BulkExportCandidate,
  type BulkExportFile,
} from "@/lib/canvas/bulk-export/plan"
import {
  CanvasBulkExportBar,
  type BulkExportBarState,
} from "./canvas-bulk-export-bar"
import { CanvasNodeSearch } from "./canvas-node-search"
import { resolveSearchJump } from "@/lib/canvas/node-search/jump"
import type {
  SearchableNode,
  SearchableNodeKind,
} from "@/lib/canvas/node-search/search"
import {
  buildNodeModelChoices,
  resolveNodeModelId,
  withNodeModelId,
} from "@/lib/canvas/node-model"
import {
  STORYBOARD_SCHEMA_VERSION,
  buildStoryboardShotPrompt,
  compileStoryboardContent,
  createStoryboardShotsFromText,
  parseStoryboardShots,
  type StoryboardShot,
} from "@/lib/canvas/storyboard"
import { getSliceDisplaySize, layoutSliceResults } from "@/lib/canvas-slicing/layout"
import {
  buildSliceMetadata,
  mergeSliceResultHolderIds,
  needsTransparentCutout,
  requiresCutoutService,
  sliceVersionPrompt,
} from "@/lib/canvas-slicing/export-plan"
import {
  sliceMetadataSchema,
  type SliceCandidate,
  type SliceRect,
} from "@/lib/canvas-slicing/schema"
import type { Bounds, CanvasMeta, CanvasSelection, CanvasSize, GenerationStatus, ImageVersion, ReferenceImage } from "@/lib/canvas/types"
import {
  runWithAutoManagedCutoutService,
  type CutoutServicePhase,
} from "@/lib/cutout/client-service"
import { normalizeVideoReferenceSource } from "@/lib/video-generation/reference-source"

const CanvasAgentShell = dynamic(
  () =>
    import("@/components/canvas-agent/canvas-agent-shell").then(
      (module) => module.CanvasAgentShell
    ),
  { ssr: false }
)

const Canvas3dPreview = dynamic(
  () =>
    import("@/components/canvas/canvas-3d-preview").then(
      (module) => module.Canvas3dPreview
    ),
  { ssr: false }
)

const Canvas3dModel = dynamic(
  () =>
    import("@/components/canvas/canvas-3d-model").then(
      (module) => module.Canvas3dModel
    ),
  { ssr: false }
)

const CANVAS_AGENT_ENABLED = ["1", "true", "yes", "on"].includes(
  (process.env.NEXT_PUBLIC_CANVAS_AGENT_ENABLED ?? "").trim().toLowerCase()
)

const DEFAULT_HOLDER_SIZE: CanvasSize = { width: 360, height: 480 }
const MAX_REFERENCE_IMAGE_BYTES = 18 * 1024 * 1024
const MAX_REFERENCE_IMAGE_EDGE = 1800
const QIAOMU_FONT_URL = "/fonts/PingFangQiaoMuTi.ttf"
const IMAGE_CANVAS_NAME = "图片画布"
const VIDEO_CANVAS_NAME = "视频画布"
const SCRIPT_CANVAS_NAME = "结构化脚本"
const SCRIPT_NODE_WIDTH = 560
const SCRIPT_NODE_HEIGHT = 640
const TEXT_CANVAS_NAME = "AI 文本"
const TEXT_NODE_WIDTH = 380
const TEXT_NODE_HEIGHT = 360
const STORYBOARD_IMAGE_WIDTH = 280
const STORYBOARD_IMAGE_HEIGHT = 373
const STORYBOARD_IMAGE_GAP = 48
const STORYBOARD_EXPANDED_EVENT = "asui:storyboard-expanded"
const TLDRAW_ASSET_URLS = {
  fonts: {
    tldraw_draw: QIAOMU_FONT_URL,
    tldraw_draw_bold: QIAOMU_FONT_URL,
    tldraw_draw_italic: QIAOMU_FONT_URL,
    tldraw_draw_italic_bold: QIAOMU_FONT_URL,
  },
}

const shapeMeta = (shape?: TLShape | null) => (shape?.meta ?? {}) as CanvasMeta
const isImageHolderShape = (shape?: TLShape | null) => {
  const meta = shapeMeta(shape)
  return meta.kind === "image-holder" || meta.asuiNode === "image-holder"
}
const isSliceResultShape = (shape?: TLShape | null) => {
  const meta = shapeMeta(shape)
  return Boolean(meta.sourceSliceHolderId || meta.sliceMetadata)
}
const isVideoNodeShape = (shape?: TLShape | null) => {
  const meta = shapeMeta(shape)
  return meta.kind === "video-node" || meta.asuiNode === "video-node"
}
const isAgentPromptShape = (shape?: TLShape | null) =>
  shapeMeta(shape).kind === "agent-prompt"
const isTextNodeShape = (shape?: TLShape | null) =>
  shapeMeta(shape).kind === "text-node"
const isScriptNodeShape = (shape?: TLShape | null) =>
  shapeMeta(shape).kind === "script-node"
const is3dPreviewShape = (shape?: TLShape | null) => {
  const meta = shapeMeta(shape)
  return meta.kind === "3d-preview" || meta.asuiNode === "3d-preview"
}
const is3dModelShape = (shape?: TLShape | null) => {
  const meta = shapeMeta(shape)
  return meta.kind === "3d-model" || meta.asuiNode === "3d-model"
}

/**
 * Free space next to a source image, measured against everything else on the
 * page. The source is excluded from the obstacle sweep so it cannot block its
 * own result.
 */
function placeVersionBesideSource(editor: Editor, sourceImageId: TLShapeId, sourceBounds: Bounds) {
  const obstacles = editor
    .getCurrentPageShapes()
    .filter((shape) => shape.id !== sourceImageId)
    .map((shape) => editor.getShapePageBounds(shape.id))
    .filter((bounds): bounds is NonNullable<typeof bounds> => Boolean(bounds))
    .map(toBounds)

  return resolveVersionPlacement({ anchor: sourceBounds, obstacles })
}

function detachNestedCanvasNodeFrames(editor: Editor) {
  const nestedNodeIds = findNestedCanvasNodeFrameIds(editor.getCurrentPageShapes())
  if (nestedNodeIds.length === 0) return

  editor.run(
    () => editor.reparentShapes(nestedNodeIds as TLShapeId[], editor.getCurrentPageId()),
    { history: "ignore" }
  )
}

function expandScriptNodeToImageNodes(editor: Editor, scriptShapeId: TLShapeId) {
  const scriptShape = editor.getShape(scriptShapeId)
  const scriptBounds = editor.getShapePageBounds(scriptShapeId)
  if (!scriptShape || !scriptBounds || !isScriptNodeShape(scriptShape)) return

  const shots = parseStoryboardShots(shapeMeta(scriptShape).storyboardShots)
  if (shots.length === 0) return
  const shotById = new Map(shots.map((shot) => [shot.id, shot]))

  const existingByShotId = new Map(
    editor.getCurrentPageShapes().flatMap((candidate) => {
      const meta = shapeMeta(candidate)
      return isImageHolderShape(candidate) &&
        meta.storyboardSourceNodeId === scriptShapeId &&
        typeof meta.storyboardShotId === "string"
        ? [[meta.storyboardShotId, candidate] as const]
        : []
    })
  )

  const plan = planStoryboardImageExpansion(
    shots.map((shot, index) => {
      const existing = existingByShotId.get(shot.id)
      const existingMeta = existing ? shapeMeta(existing) : null
      return {
        shotId: shot.id,
        shotIndex: index,
        shotTitle: shot.title,
        visual: shot.visual,
        prompt: buildStoryboardShotPrompt(shot),
        ...(existing ? { existingImageNodeId: existing.id } : {}),
        ...(existingMeta
          ? {
              existingPromptIsManual: existingMeta.promptSource === "manual",
              existingPrompt: getStringMetaValue(existingMeta, "prompt") ?? "",
              alreadyConnected: parseCanvasDataInputs(existingMeta).some(
                (edge) => edge.sourceNodeId === scriptShapeId && edge.targetPortId === "prompt"
              ),
            }
          : {}),
      }
    })
  )
  if (plan.entries.length === 0) return

  const targetIds: TLShapeId[] = []
  const obstacles = getRootCanvasObstacles(editor, new Set([scriptShapeId]))

  editor.markHistoryStoppingPoint("expand-script-storyboard")
  plan.entries.forEach((entry) => {
    let targetId: TLShapeId

    if (entry.action === "update" && entry.imageNodeId) {
      targetId = entry.imageNodeId as TLShapeId
      const existing = editor.getShape(targetId)
      if (!existing) return
      editor.updateShape({
        id: existing.id,
        type: existing.type,
        meta: {
          ...shapeMeta(existing),
          prompt: entry.prompt,
          storyboardPrompt: entry.prompt,
          storyboardShotIndex: entry.shotIndex,
          storyboardShotTitle: shotById.get(entry.shotId)?.title ?? "",
        },
      })
    } else {
      targetId = createShapeId()
      const placement = findNonOverlappingNodePlacement({
        desired: {
          x: scriptBounds.x + scriptBounds.w + 96 +
            entry.shotIndex * (STORYBOARD_IMAGE_WIDTH + STORYBOARD_IMAGE_GAP),
          y: scriptBounds.y,
          w: STORYBOARD_IMAGE_WIDTH,
          h: STORYBOARD_IMAGE_HEIGHT,
        },
        obstacles,
        margin: STORYBOARD_IMAGE_GAP,
      })
      editor.createShape({
        id: targetId,
        type: "frame",
        x: placement.x,
        y: placement.y,
        props: {
          w: STORYBOARD_IMAGE_WIDTH,
          h: STORYBOARD_IMAGE_HEIGHT,
          name: entry.nodeName,
          color: "blue",
        },
        meta: {
          kind: "image-holder",
          asuiNode: "image-holder",
          asuiMetaVersion: ASUI_META_VERSION,
          size: { width: STORYBOARD_IMAGE_WIDTH, height: STORYBOARD_IMAGE_HEIGHT },
          sizePreset: "custom",
          layoutMode: "storyboard",
          creationMode: "storyboard-expansion",
          modelId: readApiConfigFromSession().model,
          prompt: entry.prompt,
          promptSource: "storyboard",
          storyboardPrompt: entry.prompt,
          storyboardSourceNodeId: scriptShapeId,
          storyboardShotId: entry.shotId,
          storyboardShotIndex: entry.shotIndex,
          storyboardShotTitle: shotById.get(entry.shotId)?.title ?? "",
        },
      })
      obstacles.push(placement)
    }

    if (entry.needsConnection) {
      try {
        connectCanvasDataShapes(editor, scriptShapeId, targetId)
      } catch (error) {
        console.warn("Failed to connect script node to storyboard image", error)
      }
    }
    targetIds.push(targetId)
  })

  if (targetIds.length > 0) editor.select(...targetIds)
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(STORYBOARD_EXPANDED_EVENT, {
      detail: { total: targetIds.length, created: plan.createdCount },
    }))
  }
}

const STORYBOARD_VIDEO_WIDTH = 480
const STORYBOARD_VIDEO_HEIGHT = 270
const STORYBOARD_VIDEO_EXPANDED_EVENT = "asui:storyboard-video-expanded"
const SCRIPT_SOURCE_PULLED_EVENT = "asui:script-source-pulled"

/**
 * Close the production chain: turn each generated storyboard image into a
 * video node fed by that image. Mirrors expandScriptNodeToImageNodes, so a
 * re-run reuses existing video nodes and keeps hand-edited prompts.
 */
function expandStoryboardImagesToVideoNodes(editor: Editor, scriptShapeId: TLShapeId) {
  const scriptShape = editor.getShape(scriptShapeId)
  if (!scriptShape || !isScriptNodeShape(scriptShape)) return

  const shotById = new Map(
    parseStoryboardShots(shapeMeta(scriptShape).storyboardShots).map((shot) => [shot.id, shot])
  )
  if (shotById.size === 0) return

  const pageShapes = editor.getCurrentPageShapes()
  const existingVideoByShotId = new Map(
    pageShapes.flatMap((candidate) => {
      const meta = shapeMeta(candidate)
      return isVideoNodeShape(candidate) &&
        meta.storyboardSourceNodeId === scriptShapeId &&
        typeof meta.storyboardShotId === "string"
        ? [[meta.storyboardShotId, candidate] as const]
        : []
    })
  )

  const sources = pageShapes.flatMap<StoryboardVideoSource>((candidate) => {
    const meta = shapeMeta(candidate)
    if (!isImageHolderShape(candidate) || meta.storyboardSourceNodeId !== scriptShapeId) return []
    const shotId = getStringMetaValue(meta, "storyboardShotId")
    const shot = shotId ? shotById.get(shotId) : undefined
    if (!shot) return []
    const existingVideo = existingVideoByShotId.get(shot.id)
    const existingVideoMeta = existingVideo ? shapeMeta(existingVideo) : null
    return [{
      shotId: shot.id,
      shotIndex: typeof meta.storyboardShotIndex === "number" ? meta.storyboardShotIndex : 0,
      shotTitle: shot.title,
      prompt: buildStoryboardShotPrompt(shot),
      shotDurationSeconds: shot.durationSeconds,
      imageNodeId: candidate.id,
      hasGeneratedImage: Boolean(
        getLatestImageShapeIdFromHolder(editor, candidate.id as TLShapeId)
      ),
      ...(existingVideo ? { existingVideoNodeId: existingVideo.id } : {}),
      ...(existingVideoMeta
        ? {
            existingPromptIsManual: existingVideoMeta.promptSource === "manual",
            existingPrompt: getStringMetaValue(existingVideoMeta, "prompt") ?? "",
          }
        : {}),
    }]
  })

  const plan = planStoryboardVideoExpansion(sources)
  if (plan.entries.length === 0 && plan.skippedShotIds.length === 0) return

  const config = readApiConfigFromSession()
  const obstacles = getRootCanvasObstacles(editor, new Set([scriptShapeId]))
  const targetIds: TLShapeId[] = []
  let createdCount = 0
  let adjustedCount = 0

  editor.markHistoryStoppingPoint("expand-storyboard-videos")
  plan.entries.forEach((entry) => {
    if (entry.durationAdjusted) adjustedCount += 1
    let targetId: TLShapeId

    if (entry.action === "update" && entry.videoNodeId) {
      targetId = entry.videoNodeId as TLShapeId
      const existing = editor.getShape(targetId)
      if (!existing) return
      editor.updateShape({
        id: existing.id,
        type: existing.type,
        meta: {
          ...shapeMeta(existing),
          prompt: entry.prompt,
          storyboardPrompt: entry.prompt,
          videoDurationSeconds: entry.durationSeconds,
        },
      })
    } else {
      const imageBounds = editor.getShapePageBounds(entry.imageNodeId as TLShapeId)
      if (!imageBounds) return
      targetId = createShapeId()
      createdCount += 1
      const placement = findNonOverlappingNodePlacement({
        desired: {
          x: imageBounds.x,
          y: imageBounds.y + imageBounds.h + STORYBOARD_IMAGE_GAP,
          w: STORYBOARD_VIDEO_WIDTH,
          h: STORYBOARD_VIDEO_HEIGHT,
        },
        obstacles,
        margin: STORYBOARD_IMAGE_GAP,
      })
      editor.createShape({
        id: targetId,
        type: "frame",
        parentId: editor.getCurrentPageId(),
        x: placement.x,
        y: placement.y,
        props: {
          w: STORYBOARD_VIDEO_WIDTH,
          h: STORYBOARD_VIDEO_HEIGHT,
          name: storyboardNodeLabel("分镜视频", entry.shotIndex, entry.shotTitle),
        },
        meta: {
          kind: "video-node",
          asuiNode: "video-node",
          asuiMetaVersion: ASUI_META_VERSION,
          status: "draft",
          creationMode: "storyboard-video-expansion",
          modelId: config.videoModel,
          prompt: entry.prompt,
          promptSource: "storyboard",
          storyboardPrompt: entry.prompt,
          storyboardSourceNodeId: scriptShapeId,
          storyboardShotId: entry.shotId,
          videoDurationSeconds: entry.durationSeconds,
        },
      })
      obstacles.push(placement)
    }

    const targetShape = editor.getShape(targetId)
    const alreadyConnected = targetShape
      ? parseCanvasDataInputs(shapeMeta(targetShape)).some(
          (edge) => edge.sourceNodeId === entry.imageNodeId
        )
      : false
    if (!alreadyConnected) {
      try {
        connectCanvasDataShapes(editor, entry.imageNodeId as TLShapeId, targetId)
      } catch (error) {
        console.warn("Failed to connect storyboard image to video node", error)
      }
    }
    targetIds.push(targetId)
  })

  if (targetIds.length > 0) editor.select(...targetIds)
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(STORYBOARD_VIDEO_EXPANDED_EVENT, {
      detail: {
        total: targetIds.length,
        created: createdCount,
        skipped: plan.skippedShotIds.length,
        adjusted: adjustedCount,
      },
    }))
  }
}

class AsuiFrameShapeUtil extends FrameShapeUtil {
  override canReceiveNewChildrenOfType(shape: TLFrameShape, type: TLShape["type"]) {
    const decision = canvasNodeChildAcceptance(shapeMeta(shape), type)
    return decision ?? super.canReceiveNewChildrenOfType(shape, type)
  }

  override hideResizeHandles(shape: TLFrameShape) {
    return (
      isImageHolderShape(shape) ||
      isVideoNodeShape(shape) ||
      isAgentPromptShape(shape) ||
      isTextNodeShape(shape) ||
      isScriptNodeShape(shape) ||
      is3dPreviewShape(shape) ||
      is3dModelShape(shape)
    )
  }

  override hideRotateHandle(shape: TLFrameShape) {
    return (
      isImageHolderShape(shape) ||
      isVideoNodeShape(shape) ||
      isAgentPromptShape(shape) ||
      isTextNodeShape(shape) ||
      isScriptNodeShape(shape) ||
      is3dPreviewShape(shape) ||
      is3dModelShape(shape)
    )
  }

  override hideSelectionBoundsFg(shape: TLFrameShape) {
    return (
      isImageHolderShape(shape) ||
      isVideoNodeShape(shape) ||
      isAgentPromptShape(shape) ||
      isTextNodeShape(shape) ||
      isScriptNodeShape(shape) ||
      is3dPreviewShape(shape) ||
      is3dModelShape(shape)
    )
  }

  override getGeometry(shape: TLFrameShape) {
    if (
      !isImageHolderShape(shape) &&
      !isVideoNodeShape(shape) &&
      !isAgentPromptShape(shape) &&
      !isTextNodeShape(shape) &&
      !isScriptNodeShape(shape) &&
      !is3dPreviewShape(shape) &&
      !is3dModelShape(shape)
    ) {
      return super.getGeometry(shape)
    }

    const geometry = super.getGeometry(shape)
    if (!(geometry instanceof Group2d)) return geometry

    return new Group2d({
      children: [
        new Rectangle2d({
          width: shape.props.w,
          height: shape.props.h,
          isFilled: true,
        }),
        ...geometry.children.slice(1),
      ],
    })
  }

  override component(shape: TLFrameShape) {
    const content = super.component(shape)
    if (is3dModelShape(shape)) {
      const parsedSpec = parseProcedural3dModelSpec(
        shapeMeta(shape).agent3dModel
      )
      if (!parsedSpec.success) return content
      return (
        <div className="asui-3d-model-frame">
          {content}
          <HTMLContainer
            className="asui-3d-model-container"
            style={{ width: shape.props.w, height: shape.props.h }}
          >
            <Canvas3dModel
              spec={parsedSpec.data}
              onActivate={() => this.editor.select(shape.id)}
            />
          </HTMLContainer>
        </div>
      )
    }
    if (is3dPreviewShape(shape)) {
      const parsedSpec = parseSafe3dPreviewSpec(
        shapeMeta(shape).agent3dPreview
      )
      const referenceShapeIds = parsedSpec.success
        ? parsedSpec.data.referenceShapeIds
        : []
      // Shape util components are invoked as reactive React components by tldraw.
      // eslint-disable-next-line react-hooks/rules-of-hooks
      const sources = useValue(
        `3D preview sources for ${shape.id}`,
        () =>
          referenceShapeIds.flatMap((referenceShapeId) => {
            const holder = this.editor.getShape(
              referenceShapeId as TLShapeId
            )
            if (!holder || !isImageHolderShape(holder)) return []
            const imageId = getLatestImageShapeIdFromHolder(
              this.editor,
              holder.id
            )
            const src = imageId
              ? getImageShapeSource(this.editor, imageId)
              : null
            return src ? [{ shapeId: holder.id, src }] : []
          }),
        [referenceShapeIds.join("|"), shape.id]
      )
      const title = parsedSpec.success
        ? parsedSpec.data.title
        : "3D 多视角代理"

      return (
        <div className="asui-3d-preview-frame">
          {content}
          <HTMLContainer
            className="asui-3d-preview-container"
            style={{ width: shape.props.w, height: shape.props.h }}
          >
            <Canvas3dPreview
              title={title}
              sources={sources}
              onActivate={() => this.editor.select(shape.id)}
            />
          </HTMLContainer>
        </div>
      )
    }

    if (isAgentPromptShape(shape)) {
      const promptContent = String(
        shapeMeta(shape).agentPromptContent ?? ""
      )
      const updatePromptContent = (nextContent: string) => {
        const current = this.editor.getShape(shape.id)
        if (!current) return
        this.editor.updateShape({
          id: current.id,
          type: current.type,
          meta: {
            ...shapeMeta(current),
            agentPromptContent: nextContent,
            content: nextContent,
            updatedAt: new Date().toISOString(),
          },
        })
      }
      return (
        <div className="asui-agent-prompt-frame">
          {content}
          <HTMLContainer
            className="asui-agent-prompt-content"
            data-canvas-node-interactive
            style={{ width: shape.props.w, height: shape.props.h }}
          >
            <AgentPromptCard
              content={promptContent}
              onCommit={updatePromptContent}
              onResize={(delta) => {
                const next = resizeCanvasNodeSize({
                  kind: "text",
                  initial: { width: shape.props.w, height: shape.props.h },
                  delta,
                  zoom: this.editor.getZoomLevel(),
                })
                this.editor.updateShape({
                  id: shape.id,
                  type: shape.type,
                  props: { w: next.width, h: next.height },
                })
              }}
            />
          </HTMLContainer>
        </div>
      )
    }

    if (isTextNodeShape(shape)) {
      const meta = shapeMeta(shape)
      const prompt = typeof meta.prompt === "string" ? meta.prompt : ""
      const textContent = typeof meta.content === "string" ? meta.content : ""
      const editorMode = meta.editorMode === "writing" || prompt || textContent
        ? "writing"
        : "starter"
      const updateTextNode = (patch: Record<string, unknown>) => {
        const current = this.editor.getShape(shape.id)
        if (!current) return
        this.editor.updateShape({
          id: current.id,
          type: current.type,
          meta: {
            ...shapeMeta(current),
            ...patch,
            kind: "text-node",
            asuiNode: "text-node",
            updatedAt: new Date().toISOString(),
          },
        })
      }

      return (
        <div className="asui-text-node-frame">
          {content}
          <HTMLContainer
            className="asui-text-node-container"
            style={{ width: shape.props.w, height: shape.props.h }}
          >
            <TextNodeCard
              mode={editorMode}
              content={textContent}
              onContentChange={(value) => updateTextNode({ content: value, prompt: value })}
              onStartWriting={() => updateTextNode({ editorMode: "writing" })}
              onCreateTextToVideo={() => createTextToVideoWorkflow(this.editor, shape.id)}
              onCreateImageToPrompt={() => createImageToPromptWorkflow(this.editor, shape.id)}
              onResize={(delta) => {
                const next = resizeCanvasNodeSize({
                  kind: "text",
                  initial: { width: shape.props.w, height: shape.props.h },
                  delta,
                  zoom: this.editor.getZoomLevel(),
                })
                this.editor.updateShape({
                  id: shape.id,
                  type: shape.type,
                  props: { w: next.width, h: next.height },
                })
              }}
            />
          </HTMLContainer>
        </div>
      )
    }

    if (isScriptNodeShape(shape)) {
      const meta = shapeMeta(shape)
      const sourceText = typeof meta.scriptSourceText === "string" ? meta.scriptSourceText : ""
      const shots = parseStoryboardShots(meta.storyboardShots)
      const upstreamTexts = getCanvasDataTextInputs(this.editor, shape.id).flatMap((input) =>
        input.value ? [input.value] : []
      )
      const updateScript = (nextSourceText: string, nextShots: StoryboardShot[]) => {
        const current = this.editor.getShape(shape.id)
        if (!current) return
        this.editor.updateShape({
          id: current.id,
          type: current.type,
          meta: {
            ...shapeMeta(current),
            kind: "script-node",
            asuiNode: "script-node",
            storyboardSchemaVersion: STORYBOARD_SCHEMA_VERSION,
            scriptSourceText: nextSourceText,
            storyboardShots: nextShots,
            content: nextShots.length > 0
              ? compileStoryboardContent(nextShots)
              : nextSourceText.trim(),
            updatedAt: new Date().toISOString(),
          },
        })
      }

      return (
        <div className="asui-script-node-frame">
          {content}
          <HTMLContainer
            className="asui-script-node-container"
            style={{ width: shape.props.w, height: shape.props.h }}
          >
            <ScriptNodeCard
              sourceText={sourceText}
              shots={shots}
              onSourceTextChange={(value) => updateScript(value, shots)}
              onSplit={() => {
                const nextShots = createStoryboardShotsFromText(sourceText, {
                  existingShots: shots,
                })
                updateScript(sourceText, nextShots)
              }}
              onAddShot={() => updateScript(sourceText, [
                ...shots,
                {
                  id: globalThis.crypto?.randomUUID?.() ?? `storyboard-shot-${Date.now()}`,
                  title: `镜头 ${String(shots.length + 1).padStart(2, "0")}`,
                  visual: "",
                  dialogue: "",
                  durationSeconds: 5,
                },
              ])}
              onUpdateShot={(shotId, patch) => updateScript(
                sourceText,
                shots.map((shot) => shot.id === shotId ? { ...shot, ...patch } : shot)
              )}
              onRemoveShot={(shotId) => updateScript(
                sourceText,
                shots.filter((shot) => shot.id !== shotId)
              )}
              onExpand={() => expandScriptNodeToImageNodes(this.editor, shape.id)}
              onExpandVideos={() => expandStoryboardImagesToVideoNodes(this.editor, shape.id)}
              hasUpstreamText={upstreamTexts.length > 0}
              onPullUpstream={() => {
                const pull = resolveScriptSourcePull({
                  upstreamTexts,
                  currentSourceText: sourceText,
                })
                if (!pull.changed) {
                  window.dispatchEvent(new CustomEvent(SCRIPT_SOURCE_PULLED_EVENT, {
                    detail: { reason: pull.reason },
                  }))
                  return
                }
                this.editor.markHistoryStoppingPoint("pull-script-source")
                // Only the source text is replaced; splitting stays a separate
                // action so each link of the chain re-runs on its own.
                updateScript(pull.nextSourceText, shots)
                window.dispatchEvent(new CustomEvent(SCRIPT_SOURCE_PULLED_EVENT, {
                  detail: { reason: pull.reason },
                }))
              }}
              onResize={(delta) => {
                const next = resizeCanvasNodeSize({
                  kind: "script",
                  initial: { width: shape.props.w, height: shape.props.h },
                  delta,
                  zoom: this.editor.getZoomLevel(),
                })
                this.editor.updateShape({
                  id: shape.id,
                  type: shape.type,
                  props: { w: next.width, h: next.height },
                })
              }}
            />
          </HTMLContainer>
        </div>
      )
    }

    const isAsuiNode = isImageHolderShape(shape) || isVideoNodeShape(shape)
    const kind = isVideoNodeShape(shape) ? "video" : "image"
    const nodeMeta = shapeMeta(shape)
    const dataState = readCanvasDataState(nodeMeta)
    // Shape util components are invoked as reactive React components by tldraw.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const isEmpty = useValue(
      `is ${kind} canvas empty`,
      () =>
        isAsuiNode &&
        !this.editor
          .getSortedChildIdsForParent(shape.id)
          .some((childId) => ["image", "video"].includes(this.editor.getShape(childId)?.type ?? "")),
      [isAsuiNode, shape.id]
    )
    if (!isAsuiNode) return content

    return (
      <div
        className={`asui-node-frame asui-node-frame--${kind}${isSliceResultShape(shape) ? " asui-node-frame--slice" : ""}${dataState === "stale" ? " is-data-stale" : ""}`}
      >
        {content}
        {isEmpty && (
          <HTMLContainer
            className="canvas-idle-dot-grid-container"
            style={{ width: shape.props.w, height: shape.props.h }}
          >
            <CanvasIdleDotGrid />
            <div className="canvas-idle-prompt" aria-hidden="true">
              <HugeiconsIcon
                icon={kind === "video" ? Video01Icon : Image01Icon}
                size={20}
                strokeWidth={1.6}
              />
              <span>在底部面板输入 Prompt 生成{kind === "video" ? "视频" : "图片"}</span>
            </div>
          </HTMLContainer>
        )}
      </div>
    )
  }

  override getIndicatorPath(shape: TLFrameShape) {
    if (isAgentPromptShape(shape) || isTextNodeShape(shape) || isScriptNodeShape(shape)) {
      const path = new Path2D()
      path.roundRect(0, 0, shape.props.w, shape.props.h, 18)
      return path
    }
    if (
      !isImageHolderShape(shape) &&
      !isVideoNodeShape(shape) &&
      !is3dPreviewShape(shape) &&
      !is3dModelShape(shape)
    ) {
      return super.getIndicatorPath(shape)
    }

    const path = new Path2D()
    path.roundRect(0, 0, shape.props.w, shape.props.h, isSliceResultShape(shape) ? 8 : 30)
    return path
  }
}

const TLDRAW_COMPONENTS = {
  ImageToolbar: null,
  PageMenu: TldrawProjectMenu,
  QuickActions: CanvasQuickActions,
  StylePanel: null,
  Toolbar: CanvasMainToolbar,
}

class AsuiSnapIndicatorOverlayUtil extends SnapIndicatorOverlayUtil {
  override render(
    context: CanvasRenderingContext2D,
    overlays: TLSnapIndicatorOverlay[]
  ) {
    const zoom = this.editor.getZoomLevel()

    context.save()
    context.setLineDash([6 / zoom, 5 / zoom])
    context.lineCap = "round"
    super.render(context, overlays)
    context.restore()
  }
}

const TLDRAW_OVERLAY_UTILS = [AsuiSnapIndicatorOverlayUtil]

/**
 * Double clicking empty canvas opens the add-node menu instead of creating a
 * bare text shape. tldraw exposes this as a first-class option, so the menu
 * does not have to fight the select tool's own double-click handling.
 */
const TLDRAW_OPTIONS = { createTextOnCanvasDoubleClick: false }

const ADD_NODE_MENU_GROUPS = buildAddNodeMenuGroups()

function applyAsuiCanvasTheme(editor: Editor) {
  const theme = editor.getCurrentTheme()
  editor.updateTheme({
    ...theme,
    colors: {
      light: {
        ...theme.colors.light,
        selectionStroke: "#A3FE44",
        selectionFill: "rgb(163 254 68 / 18%)",
        snap: "#A3FE44",
      },
      dark: {
        ...theme.colors.dark,
        selectionStroke: "#A3FE44",
        selectionFill: "rgb(163 254 68 / 18%)",
        snap: "#A3FE44",
      },
    },
  })
}

class AsuiImageShapeUtil extends ImageShapeUtil {
  override getIndicatorPath(shape: TLImageShape) {
    const meta = shapeMeta(shape)
    if (meta.kind === "generated-image" || meta.asuiNode === "generated-image") {
      return undefined
    }
    return super.getIndicatorPath(shape)
  }

  override component(shape: TLImageShape) {
    const content = super.component(shape)
    const meta = shapeMeta(shape)
    if (meta.kind !== "generated-image" && meta.asuiNode !== "generated-image") {
      return content
    }

    return (
      <div
        className="asui-generated-media"
        style={{ width: shape.props.w, height: shape.props.h }}
      >
        {content}
      </div>
    )
  }
}

class AsuiVideoShapeUtil extends VideoShapeUtil {
  override getIndicatorPath(shape: TLVideoShape) {
    const meta = shapeMeta(shape)
    if (meta.kind === "generated-video" || meta.asuiNode === "generated-video") {
      return new Path2D()
    }
    return super.getIndicatorPath(shape)
  }

  override component(shape: TLVideoShape) {
    const content = super.component(shape)
    const meta = shapeMeta(shape)
    if (meta.kind !== "generated-video" && meta.asuiNode !== "generated-video") {
      return content
    }

    return (
      <div
        className="asui-generated-media"
        style={{ width: shape.props.w, height: shape.props.h }}
      >
        {content}
      </div>
    )
  }
}

const TLDRAW_SHAPE_UTILS = [
  AsuiFrameShapeUtil,
  AsuiImageShapeUtil,
  AsuiVideoShapeUtil,
]
const externalVersionIdForShape = (shapeId: string) => `external:${shapeId}`
const isExternalVersionId = (versionId?: string) => Boolean(versionId?.startsWith("external:"))
const parentVersionIdFromCanvasVersionId = (versionId?: string) =>
  versionId && !isExternalVersionId(versionId) ? versionId : undefined
const getCanvasImageVersionId = (shape: TLShape) => {
  const meta = shapeMeta(shape)
  return typeof meta.versionId === "string" ? meta.versionId : externalVersionIdForShape(shape.id)
}
const isCanvasSizePresetId = (value: unknown): value is CanvasSizePresetId =>
  typeof value === "string" && ["custom", "1:1", "2:3", "3:4", "9:16", "3:2", "16:9", "a4", "web"].includes(value)

const errorMessage = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback)

/**
 * Message for a failed generation: what happened, then what to do about it.
 * Other failures (backup, cutout, packaging) keep using `errorMessage`.
 */
const generationErrorMessage = (error: unknown) => {
  const failure = classifyThrownGenerationFailure(error)
  return `${failure.message}\n${failure.nextStep}`
}

type RecoveryComparison = Extract<
  UntouchedCanvasComparison,
  { status: "browser-new" | "conflict" }
>

function persistRuntimeVersionsMetadata(
  editor: Editor,
  versions: readonly ImageVersion[]
) {
  const document = editor.store.get(TLDOCUMENT_ID)
  if (!document) return
  const canonical = canonicalizeRuntimeVersions(versions)
  const current = (document.meta as Record<string, unknown>)[VERSION_METADATA_KEY]
  const next = {
    schemaVersion: VERSION_METADATA_SCHEMA_VERSION,
    versions: canonical,
  }
  if (JSON.stringify(current) === JSON.stringify(next)) return
  editor.store.update(TLDOCUMENT_ID, (record) => ({
    ...record,
    meta: {
      ...record.meta,
      [VERSION_METADATA_KEY]: next,
    },
  }))
}

function parseCanvasForEditor(editor: Editor, canvas: CanvasDocument) {
  const parsed = parseTldrawJsonFile({
    schema: editor.store.schema,
    json: JSON.stringify(canvas),
  })
  if (!parsed.ok) {
    throw new Error("备份中的画布无法通过当前编辑器校验")
  }
  return parsed.value.getStoreSnapshot()
}
const cutoutPhaseLabel: Record<CutoutServicePhase, string> = {
  starting: "正在启动抠图服务",
  processing: "正在识别主体并移除背景",
  stopping: "正在关闭抠图服务",
}

const toBounds = (box: { x: number; y: number; w: number; h: number }): Bounds => ({
  x: box.x,
  y: box.y,
  w: box.w,
  h: box.h,
})

function getRootCanvasObstacles(editor: Editor, excludedIds = new Set<TLShapeId>()) {
  const pageId = editor.getCurrentPageId()
  return editor.getCurrentPageShapes().flatMap((shape) => {
    if (shape.parentId !== pageId || excludedIds.has(shape.id as TLShapeId)) return []
    const bounds = editor.getShapePageBounds(shape.id)
    return bounds ? [toBounds(bounds)] : []
  })
}

function placeRootCanvasNode(
  editor: Editor,
  desired: Bounds,
  options: {
    direction?: "right" | "left" | "below"
    margin?: number
    excludedIds?: Set<TLShapeId>
  } = {}
) {
  return findNonOverlappingNodePlacement({
    desired,
    obstacles: getRootCanvasObstacles(editor, options.excludedIds),
    direction: options.direction,
    margin: options.margin,
  })
}

type ConnectorSide = "left" | "right"

type FloatingPanelPosition = {
  x: number
  y: number
  width: number
}

type NodeConnectorMenu = {
  x: number
  y: number
  sourceShapeId: TLShapeId
  sourceKind: CanvasDataNodeKind
  side: ConnectorSide
  pagePoint?: { x: number; y: number }
}

type NodeConnectorDrag = {
  sourceShapeId: TLShapeId
  side: ConnectorSide
  start: { x: number; y: number }
  current: { x: number; y: number }
  active: boolean
  targetShapeId?: TLShapeId
  validation?: "valid" | "invalid"
  validationMessage?: string
}

type SelectedCanvasDataNode = {
  id: TLShapeId
  kind: CanvasDataNodeKind
  bounds: Bounds
  inputEdges: CanvasDataEdge[]
  dataState: CanvasDataState
  selected: boolean
  hasOutput: boolean
  size?: CanvasSize
  zoom: number
}

type CanvasDataNodeOverlay = SelectedCanvasDataNode

type CanvasDataInputSummary = {
  edgeId: string
  sourceNodeId: TLShapeId
  label: string
  dataType: CanvasDataType
  status: "current" | "stale" | "missing"
}

type CanvasSlicingSession = {
  sessionId: string
  sourceHolderId: TLShapeId
  sourceImageId: TLShapeId
  sourceVersionId?: string
  sourceImageSrc: string
  sourceWidth: number
  sourceHeight: number
  phase: CanvasSlicingPhase
  mode?: "automatic" | "manual"
  isSupplementing?: boolean
  candidates: SliceCandidate[]
  selectedIds: Set<string>
}

function getViewportShapeBounds(editor: Editor, shapeId: TLShapeId): Bounds | null {
  const bounds = editor.getShapePageBounds(shapeId)
  if (!bounds) return null

  const topLeft = editor.pageToViewport({ x: bounds.x, y: bounds.y })
  const bottomRight = editor.pageToViewport({ x: bounds.x + bounds.w, y: bounds.y + bounds.h })

  return {
    x: topLeft.x,
    y: topLeft.y,
    w: Math.max(1, bottomRight.x - topLeft.x),
    h: Math.max(1, bottomRight.y - topLeft.y),
  }
}

function getFloatingPanelPosition(bounds: Bounds): FloatingPanelPosition {
  const panelHeight = 190
  const viewport = getCanvasAppViewportSize()
  const canvasViewportWidth = viewport.width
  const panelWidth = generationPanelWidthForViewport(canvasViewportWidth)
  return {
    ...placeFloatingPanel({
      bounds,
      viewport,
      panel: { width: panelWidth, height: panelHeight },
    }),
    width: panelWidth,
  }
}

function getCanvasAppViewportSize() {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return { width: 1024, height: 768 }
  }

  const bounds = document.querySelector<HTMLElement>(".canvas-app-shell")?.getBoundingClientRect()
  return {
    width: Math.max(1, bounds?.width ?? window.innerWidth),
    height: Math.max(1, bounds?.height ?? window.innerHeight),
  }
}

function focusCanvasBounds(editor: Editor, bounds: Bounds, duration = 220) {
  editor.zoomToBounds(bounds, {
    inset: 80,
    targetZoom: boundedAutoFocusZoom(editor.getZoomLevel()),
    animation: { duration },
  })
}

function focusCanvasShape(editor: Editor, shapeId: TLShapeId, duration = 220) {
  const bounds = editor.getShapePageBounds(shapeId)
  if (bounds) focusCanvasBounds(editor, toBounds(bounds), duration)
}

function revealDockedGenerationPanel(
  editor: Editor,
  shapeId: TLShapeId,
  viewportBounds: Bounds
) {
  const panelHeight = 190
  const gap = 14
  const safeBottom = 80
  const panelPosition = getFloatingPanelPosition(viewportBounds)
  if (panelPosition.y + panelHeight <= window.innerHeight - safeBottom) return
  const pageBounds = editor.getShapePageBounds(shapeId)
  if (!pageBounds) return
  editor.zoomToBounds(
    getDockedPanelRevealBounds({
      bounds: toBounds(pageBounds),
      zoom: editor.getZoomLevel(),
      panelHeight,
      gap,
      safeBottom,
    }),
    {
      inset: 64,
      targetZoom: Math.min(1, editor.getZoomLevel()),
      animation: { duration: 220 },
    }
  )
}

function positionsMatch(
  current: FloatingPanelPosition | null,
  next: FloatingPanelPosition | null,
  tolerance = 0.25
) {
  if (!current || !next) return current === next

  return Math.abs(current.x - next.x) < tolerance &&
    Math.abs(current.y - next.y) < tolerance &&
    Math.abs(current.width - next.width) < tolerance
}

function boundsMatch(current: Bounds | null, next: Bounds | null, tolerance = 0.25) {
  if (!current || !next) return current === next

  return (
    Math.abs(current.x - next.x) < tolerance &&
    Math.abs(current.y - next.y) < tolerance &&
    Math.abs(current.w - next.w) < tolerance &&
    Math.abs(current.h - next.h) < tolerance
  )
}

function getPagePointFromViewportPoint(editor: Editor, point: { x: number; y: number }) {
  const viewportPageBounds = editor.getViewportPageBounds()
  const topLeft = editor.pageToViewport({ x: viewportPageBounds.x, y: viewportPageBounds.y })
  const bottomRight = editor.pageToViewport({
    x: viewportPageBounds.x + viewportPageBounds.w,
    y: viewportPageBounds.y + viewportPageBounds.h,
  })
  const viewportWidth = Math.max(1, bottomRight.x - topLeft.x)
  const viewportHeight = Math.max(1, bottomRight.y - topLeft.y)

  return {
    x: viewportPageBounds.x + ((point.x - topLeft.x) / viewportWidth) * viewportPageBounds.w,
    y: viewportPageBounds.y + ((point.y - topLeft.y) / viewportHeight) * viewportPageBounds.h,
  }
}

function getHolderAtPagePoint(editor: Editor, point: { x: number; y: number }) {
  return (
    editor
      .getCurrentPageShapes()
      .map((shape) => {
        const meta = shapeMeta(shape)
        const isHolder = meta.kind === "image-holder" || meta.asuiNode === "image-holder"
        if (!isHolder || (shape.type !== "frame" && shape.type !== "geo")) return null
        const bounds = editor.getShapePageBounds(shape.id)
        if (!bounds) return null
        const normalizedBounds = toBounds(bounds)
        const containsPoint =
          point.x >= normalizedBounds.x &&
          point.x <= normalizedBounds.x + normalizedBounds.w &&
          point.y >= normalizedBounds.y &&
          point.y <= normalizedBounds.y + normalizedBounds.h
        if (!containsPoint) return null

        return {
          id: shape.id as TLShapeId,
          area: normalizedBounds.w * normalizedBounds.h,
        }
      })
      .filter((candidate): candidate is { id: TLShapeId; area: number } => Boolean(candidate))
      .sort((a, b) => a.area - b.area)[0]?.id ?? null
  )
}

function getCanvasNodeFrameIdForDirectHit(editor: Editor, shape?: TLShape | null) {
  if (!shape) return null
  if (
    shape.type === "frame" &&
    (
      isImageHolderShape(shape) ||
      isVideoNodeShape(shape) ||
      isAgentPromptShape(shape) ||
      isTextNodeShape(shape) ||
      isScriptNodeShape(shape)
    )
  ) {
    return shape.id as TLShapeId
  }
  if (shape.type !== "image" && shape.type !== "video") return null

  let parentId = shape.parentId
  let outermostCanvasNodeId: TLShapeId | null = null

  while (String(parentId).startsWith("shape:")) {
    const parent = editor.getShape(parentId as TLShapeId)
    if (!parent) break
    if (
      parent.type === "frame" &&
      (
        isImageHolderShape(parent) ||
        isVideoNodeShape(parent) ||
        isAgentPromptShape(parent) ||
        isTextNodeShape(parent) ||
        isScriptNodeShape(parent)
      )
    ) {
      outermostCanvasNodeId = parent.id as TLShapeId
    }
    parentId = parent.parentId
  }

  return outermostCanvasNodeId
}

function connectorAnchor(bounds: Bounds, side: ConnectorSide) {
  return {
    x: side === "left" ? bounds.x : bounds.x + bounds.w,
    y: bounds.y + bounds.h / 2,
  }
}

function getCanvasDataNodeKind(shape?: TLShape | null): CanvasDataNodeKind {
  if (!shape) return "unknown"
  const meta = shapeMeta(shape)
  if (isImageHolderShape(shape) || shape.type === "image") return "image"
  if (isVideoNodeShape(shape) || shape.type === "video") return "video"
  if (isAgentPromptShape(shape) || isTextNodeShape(shape)) return "text"
  if (meta.kind === "audio-node") return "audio"
  if (meta.kind === "script-node") return "script"
  if (meta.kind === "material-node") return "material"
  if (is3dPreviewShape(shape)) return "preview-3d"
  if (is3dModelShape(shape)) return "model-3d"
  return "unknown"
}

function followConnectorPointer(event: ReactPointerEvent<HTMLButtonElement>, anchor: { x: number; y: number }) {
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
  const attraction = connectorAttraction({ pointer: { x: event.clientX, y: event.clientY }, anchor, reducedMotion })
  event.currentTarget.style.setProperty("--connector-attract-x", `${attraction.x}px`)
  event.currentTarget.style.setProperty("--connector-attract-y", `${attraction.y}px`)
}

function resetConnectorPointer(event: ReactPointerEvent<HTMLButtonElement>) {
  event.currentTarget.style.setProperty("--connector-attract-x", "0px")
  event.currentTarget.style.setProperty("--connector-attract-y", "0px")
}

function getCanvasDataNodeIdForShape(editor: Editor, shape?: TLShape | null): TLShapeId | null {
  if (!shape) return null
  if (getCanvasDataNodeKind(shape) !== "unknown" && shape.type === "frame") {
    return shape.id as TLShapeId
  }

  let parentId = shape.parentId
  while (String(parentId).startsWith("shape:")) {
    const parent = editor.getShape(parentId as TLShapeId)
    if (!parent) break
    if (getCanvasDataNodeKind(parent) !== "unknown") return parent.id as TLShapeId
    parentId = parent.parentId
  }

  return getCanvasDataNodeKind(shape) !== "unknown" ? (shape.id as TLShapeId) : null
}

function getCanvasDataNodeId(editor: Editor, shapeId: string | TLShapeId) {
  return getCanvasDataNodeIdForShape(editor, editor.getShape(shapeId as TLShapeId))
}

function hasCanvasDataNodeOutput(editor: Editor, shape: TLShape, kind: CanvasDataNodeKind) {
  const meta = shapeMeta(shape)
  if (kind === "image") {
    return shape.type === "image" || Boolean(getLatestImageShapeIdFromHolder(editor, shape.id as TLShapeId))
  }
  if (kind === "video") {
    if (shape.type === "video") return true
    const latestVideoShapeId = getStringMetaValue(meta, "latestVideoShapeId")
    return Boolean(latestVideoShapeId && editor.getShape(latestVideoShapeId as TLShapeId))
  }
  if (kind === "text" || kind === "script") {
    return Boolean(getStringMetaValue(meta, "content") || getStringMetaValue(meta, "agentPromptContent"))
  }
  return Boolean(getStringMetaValue(meta, "outputId"))
}

function getCanvasDataNodeRevision(shape: TLShape, kind: CanvasDataNodeKind) {
  const meta = shapeMeta(shape)
  if (shape.type === "image") {
    return computeCanvasDataNodeRevision(kind, {
      latestVersionId: meta.versionId,
      latestImageShapeId: shape.id,
    })
  }
  if (shape.type === "video") {
    return computeCanvasDataNodeRevision(kind, {
      latestVideoShapeId: shape.id,
      videoTaskId: meta.taskId,
    })
  }
  return computeCanvasDataNodeRevision(kind, meta)
}

function buildCanvasDataGraph(editor: Editor): CanvasDataGraphNode[] {
  return editor.getCurrentPageShapes().flatMap((shape) => {
    const kind = getCanvasDataNodeKind(shape)
    if (kind === "unknown") return []
    const canonicalId = getCanvasDataNodeIdForShape(editor, shape)
    if (!canonicalId || canonicalId !== shape.id) return []
    const meta = shapeMeta(shape)
    return [{
      id: shape.id,
      kind,
      revision: getCanvasDataNodeRevision(shape, kind),
      inputEdges: parseCanvasDataInputs(meta),
      dataState: readCanvasDataState(meta),
      staleFromNodeIds: getStringArrayMetaValue(meta, "staleFromNodeIds"),
      staleAt: getStringMetaValue(meta, "staleAt"),
      hasOutput: hasCanvasDataNodeOutput(editor, shape, kind),
    }]
  })
}

function buildEffectiveCanvasDataGraph(editor: Editor): CanvasDataGraphNode[] {
  return reconcileCanvasDataGraphState(buildCanvasDataGraph(editor))
}

function getEffectiveCanvasDataNodeState(
  editor: Editor,
  nodeId: TLShapeId
): CanvasDataState {
  return buildEffectiveCanvasDataGraph(editor).find((node) => node.id === nodeId)?.dataState ?? "fresh"
}

function dataGraphNodeChanged(current: CanvasDataGraphNode, next: CanvasDataGraphNode) {
  return JSON.stringify({
    inputEdges: current.inputEdges,
    dataState: current.dataState,
    staleFromNodeIds: current.staleFromNodeIds ?? [],
    staleAt: current.staleAt ?? null,
  }) !== JSON.stringify({
    inputEdges: next.inputEdges,
    dataState: next.dataState,
    staleFromNodeIds: next.staleFromNodeIds ?? [],
    staleAt: next.staleAt ?? null,
  })
}

function persistCanvasDataGraphNodes(
  editor: Editor,
  currentNodes: CanvasDataGraphNode[],
  nextNodes: CanvasDataGraphNode[]
) {
  const currentById = new Map(currentNodes.map((node) => [node.id, node]))
  for (const nextNode of nextNodes) {
    const current = currentById.get(nextNode.id)
    if (!current || !dataGraphNodeChanged(current, nextNode)) continue
    const shape = editor.getShape(nextNode.id as TLShapeId)
    if (!shape) continue
    editor.updateShape({
      id: shape.id,
      type: shape.type,
      meta: withCanvasDataGraphMeta(shapeMeta(shape), nextNode),
    })
  }
}

function connectCanvasDataShapes(editor: Editor, sourceShapeId: TLShapeId, targetShapeId: TLShapeId) {
  const sourceNodeId = getCanvasDataNodeId(editor, sourceShapeId)
  const targetNodeId = getCanvasDataNodeId(editor, targetShapeId)
  if (!sourceNodeId || !targetNodeId) {
    throw new CanvasDataGraphError("missing-node", "找不到连线两端的节点")
  }

  const currentNodes = buildEffectiveCanvasDataGraph(editor)
  const result = connectCanvasDataNodes({
    nodes: currentNodes,
    sourceNodeId,
    targetNodeId,
  })
  const targetNode = result.nodes.find((node) => node.id === targetNodeId)
  const targetShape = editor.getShape(targetNodeId)
  if (!targetNode || !targetShape) {
    throw new CanvasDataGraphError("missing-node", "找不到连线目标节点")
  }
  const targetMeta = shapeMeta(targetShape)
  const legacySourceShapeId =
    getCanvasDataNodeKind(targetShape) === "video" &&
    result.edge.dataType === "image" &&
    typeof targetMeta.sourceShapeId !== "string"
      ? sourceNodeId
      : getStringMetaValue(targetMeta, "sourceShapeId")

  editor.updateShape({
    id: targetShape.id,
    type: targetShape.type,
    meta: {
      ...withCanvasDataGraphMeta(targetMeta, targetNode),
      sourceShapeId: legacySourceShapeId ?? null,
    },
  })
  return result.edge
}

function setTextNodeWritingMode(editor: Editor, textNodeId: TLShapeId) {
  const shape = editor.getShape(textNodeId)
  if (!shape) return
  editor.updateShape({
    id: shape.id,
    type: shape.type,
    meta: {
      ...shapeMeta(shape),
      editorMode: "writing",
      updatedAt: new Date().toISOString(),
    },
  })
}

function focusCreatedWorkflow(
  editor: Editor,
  nodeIds: readonly TLShapeId[],
  targetNodeId: TLShapeId
) {
  editor.select(...nodeIds)
  const bounds = nodeIds
    .map((nodeId) => editor.getShapePageBounds(nodeId))
    .filter((value): value is NonNullable<typeof value> => Boolean(value))
  if (bounds.length > 0) {
    const left = Math.min(...bounds.map((value) => value.x))
    const top = Math.min(...bounds.map((value) => value.y))
    const right = Math.max(...bounds.map((value) => value.x + value.w))
    const bottom = Math.max(...bounds.map((value) => value.y + value.h))
    editor.zoomToBounds(
      { x: left, y: top, w: right - left, h: bottom - top },
      {
        inset: 80,
        targetZoom: Math.min(1, editor.getZoomLevel()),
        animation: { duration: 220 },
      }
    )
  }
  window.setTimeout(() => {
    if (!editor.getShape(targetNodeId)) return
    editor.select(targetNodeId)
  }, 240)
}

/**
 * Apply a workflow preset: create its node, link it, and focus whichever node
 * the user types into next. Every decision that differs between presets —
 * node kind, placement direction, link direction, focus — comes from
 * `workflow-presets.ts`; this function only carries them out.
 */
function createWorkflowPreset(
  editor: Editor,
  textNodeId: TLShapeId,
  preset: WorkflowPreset
) {
  const bounds = editor.getShapePageBounds(textNodeId)
  if (!bounds) return
  const spec = getWorkflowPresetSpec(preset)
  const config = readApiConfigFromSession()
  const createdId = createShapeId()
  const link = resolveWorkflowPresetLink(preset, {
    existingNodeId: textNodeId,
    createdNodeId: createdId,
  })
  // The created node sits on whichever end of the link is not the text node.
  const slots = getWorkflowPresetPlacement(preset, toBounds(bounds))
  const placement = placeRootCanvasNode(
    editor,
    link.targetNodeId === createdId ? slots.target : slots.source,
    {
      direction: spec.placementDirection,
      margin: spec.placementMargin,
      excludedIds: new Set([textNodeId]),
    }
  )

  editor.markHistoryStoppingPoint(`create-${preset}-workflow`)
  editor.createShape({
    id: createdId,
    type: "frame",
    parentId: editor.getCurrentPageId(),
    x: placement.x,
    y: placement.y,
    props: {
      w: placement.w,
      h: placement.h,
      name: spec.createdNodeKind === "video-node" ? VIDEO_CANVAS_NAME : IMAGE_CANVAS_NAME,
      ...(spec.createdNodeKind === "image-holder" ? { color: "blue" as const } : {}),
    },
    meta: spec.createdNodeKind === "video-node"
      ? {
          kind: "video-node",
          asuiNode: "video-node",
          asuiMetaVersion: ASUI_META_VERSION,
          status: "draft",
          creationMode: spec.creationMode,
          modelId: config.videoModel,
          prompt: "",
        }
      : {
          kind: "image-holder",
          asuiNode: "image-holder",
          asuiMetaVersion: ASUI_META_VERSION,
          size: { width: placement.w, height: placement.h },
          sizePreset: "custom",
          layoutMode: "manual",
          modelId: config.model,
          prompt: "",
          creationMode: spec.creationMode,
        },
  })

  try {
    setTextNodeWritingMode(editor, textNodeId)
    connectCanvasDataShapes(
      editor,
      link.sourceNodeId as TLShapeId,
      link.targetNodeId as TLShapeId
    )
    focusCreatedWorkflow(
      editor,
      [textNodeId, createdId],
      spec.focus === "created" ? createdId : textNodeId
    )
  } catch (error) {
    editor.deleteShape(createdId)
    console.warn(`Failed to create ${preset} workflow`, error)
  }
}

function createTextToVideoWorkflow(editor: Editor, textNodeId: TLShapeId) {
  createWorkflowPreset(editor, textNodeId, "text-to-video")
}

function createImageToPromptWorkflow(editor: Editor, textNodeId: TLShapeId) {
  createWorkflowPreset(editor, textNodeId, "image-to-prompt")
}

function migrateLegacyCanvasDataInputs(editor: Editor) {
  for (const shape of editor.getCurrentPageShapes()) {
    if (!isVideoNodeShape(shape)) continue
    const meta = shapeMeta(shape)
    if (parseCanvasDataInputs(meta).length > 0 || typeof meta.sourceShapeId !== "string") continue
    const sourceNodeId = getCanvasDataNodeId(editor, meta.sourceShapeId as TLShapeId)
    if (!sourceNodeId) continue
    try {
      connectCanvasDataShapes(editor, sourceNodeId, shape.id as TLShapeId)
      const nextShape = editor.getShape(shape.id)
      if (!nextShape) continue
      const nextMeta = shapeMeta(nextShape)
      editor.updateShape({
        id: nextShape.id,
        type: nextShape.type,
        meta: {
          ...nextMeta,
          dataState: "fresh",
          staleFromNodeIds: [],
          staleAt: null,
        },
      })
    } catch (error) {
      console.warn("Failed to migrate legacy canvas data input", error)
    }
  }
}

function syncCanvasDataGraphRevisions(editor: Editor, previousRevisions: Map<string, string>) {
  const persistedNodes = buildCanvasDataGraph(editor)
  const currentNodes = reconcileCanvasDataGraphState(persistedNodes)
  persistCanvasDataGraphNodes(editor, persistedNodes, currentNodes)
  const currentRevisions = new Map(currentNodes.map((node) => [node.id, node.revision]))
  const changedNodeIds = [
    ...currentNodes.flatMap((node) => {
      const previous = previousRevisions.get(node.id)
      return previous !== undefined && previous !== node.revision ? [node.id] : []
    }),
    ...Array.from(previousRevisions.keys()).filter((id) => !currentRevisions.has(id)),
  ]

  previousRevisions.clear()
  for (const [id, revision] of currentRevisions) previousRevisions.set(id, revision)
  if (changedNodeIds.length === 0) return

  let nextNodes = currentNodes
  for (const changedNodeId of changedNodeIds) {
    if (currentRevisions.has(changedNodeId)) {
      nextNodes = refreshCanvasDataNode(nextNodes, changedNodeId)
    }
  }
  nextNodes = markCanvasDownstreamStale(nextNodes, changedNodeIds)
  persistCanvasDataGraphNodes(editor, currentNodes, nextNodes)
}

function getCanvasDataNodeLinks(editor: Editor): CanvasNodeLink[] {
  const nodes = buildEffectiveCanvasDataGraph(editor)
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const selectedNodeIds = new Set<string>(
    editor.getSelectedShapeIds().flatMap((shapeId) => {
      const nodeId = getCanvasDataNodeId(editor, shapeId)
      return nodeId ? [nodeId] : []
    })
  )
  return nodes.flatMap((targetNode) =>
    targetNode.inputEdges.flatMap((edge) => {
      const sourceNode = nodeById.get(edge.sourceNodeId)
      const sourceBounds = getViewportShapeBounds(editor, edge.sourceNodeId as TLShapeId)
      const targetBounds = getViewportShapeBounds(editor, targetNode.id as TLShapeId)
      if (!sourceBounds || !targetBounds) return []
      const sourceIsLeft = sourceBounds.x + sourceBounds.w / 2 < targetBounds.x + targetBounds.w / 2
      const state = !sourceNode
        ? "missing"
        : targetNode.dataState === "stale" || sourceNode.revision !== edge.sourceRevision
          ? "stale"
          : "fresh"
      return [{
        id: edge.id,
        source: connectorAnchor(sourceBounds, sourceIsLeft ? "right" : "left"),
        target: connectorAnchor(targetBounds, sourceIsLeft ? "left" : "right"),
        dataType: edge.dataType,
        state,
        selected: selectedNodeIds.has(edge.sourceNodeId) || selectedNodeIds.has(targetNode.id),
        sourceShapeId: edge.sourceNodeId as TLShapeId,
        targetShapeId: targetNode.id as TLShapeId,
      }]
    })
  )
}

function getCanvasDataNodeOverlays(editor: Editor): CanvasDataNodeOverlay[] {
  const selectedNodeIds = new Set<string>(
    editor.getSelectedShapeIds().flatMap((shapeId) => {
      const nodeId = getCanvasDataNodeId(editor, shapeId)
      return nodeId ? [nodeId] : []
    })
  )
  return buildEffectiveCanvasDataGraph(editor).flatMap((node) => {
    const bounds = getViewportShapeBounds(editor, node.id as TLShapeId)
    if (!bounds) return []
    const shape = editor.getShape(node.id as TLShapeId)
    const size = shape?.type === "frame"
      ? { width: shape.props.w, height: shape.props.h }
      : undefined
    return [{
      id: node.id as TLShapeId,
      kind: node.kind,
      bounds,
      inputEdges: node.inputEdges,
      dataState: node.dataState,
      selected: selectedNodeIds.has(node.id),
      hasOutput: Boolean(node.hasOutput),
      size,
      zoom: editor.getZoomLevel(),
    }]
  })
}

function getCanvasDataInputSummaries(
  editor: Editor,
  targetShapeId: TLShapeId
): CanvasDataInputSummary[] {
  const targetNodeId = getCanvasDataNodeId(editor, targetShapeId)
  if (!targetNodeId) return []
  const nodes = buildEffectiveCanvasDataGraph(editor)
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const target = nodeById.get(targetNodeId)
  if (!target) return []
  return target.inputEdges.map((edge, index) => {
    const source = nodeById.get(edge.sourceNodeId)
    const sourceShape = editor.getShape(edge.sourceNodeId as TLShapeId)
    const sourceName = sourceShape?.type === "frame" ? String(sourceShape.props.name || "") : ""
    return {
      edgeId: edge.id,
      sourceNodeId: edge.sourceNodeId as TLShapeId,
      label: sourceName || `${edge.dataType === "image" ? "图片" : edge.dataType === "video" ? "视频" : "节点"} ${index + 1}`,
      dataType: edge.dataType,
      status: !source
        ? "missing"
        : target.dataState === "stale" || source.revision !== edge.sourceRevision
          ? "stale"
          : "current",
    }
  })
}

function getVersionNodeLinks(editor: Editor): CanvasNodeLink[] {
  const selectedShapeIds = new Set(editor.getSelectedShapeIds())
  return editor
    .getCurrentPageShapes()
    .flatMap((shape): CanvasNodeLink[] => {
      const meta = shapeMeta(shape)
      if (meta.kind !== "generated-image" && meta.asuiNode !== "generated-image") return []
      if (typeof meta.sourceShapeId !== "string") return []

      const sourceBounds = getViewportShapeBounds(editor, meta.sourceShapeId as TLShapeId)
      const targetBounds = getViewportShapeBounds(editor, shape.id as TLShapeId)
      if (!sourceBounds || !targetBounds) return []

      const sourceIsLeft = sourceBounds.x + sourceBounds.w / 2 < targetBounds.x + targetBounds.w / 2
      return [{
        id: `version-${meta.sourceShapeId}-${shape.id}`,
        source: connectorAnchor(sourceBounds, sourceIsLeft ? "right" : "left"),
        target: connectorAnchor(targetBounds, sourceIsLeft ? "left" : "right"),
        selected: selectedShapeIds.has(meta.sourceShapeId as TLShapeId) || selectedShapeIds.has(shape.id),
      }]
    })
}

function migrateVersionLinkArrows(editor: Editor) {
  const arrowsToDelete: TLShapeId[] = []

  for (const shape of editor.getCurrentPageShapes()) {
    const meta = shapeMeta(shape)
    if (shape.type !== "arrow") continue
    if (meta.kind !== "version-link" && meta.asuiNode !== "version-link") continue
    if (typeof meta.sourceShapeId !== "string" || typeof meta.targetShapeId !== "string") continue

    const targetShape = editor.getShape(meta.targetShapeId as TLShapeId)
    if (targetShape) {
      editor.updateShape({
        id: targetShape.id,
        type: targetShape.type,
        meta: {
          ...targetShape.meta,
          sourceShapeId: meta.sourceShapeId,
          sourceAnnotationIds: Array.isArray(meta.sourceAnnotationIds) ? meta.sourceAnnotationIds : [],
        },
      })
    }
    arrowsToDelete.push(shape.id as TLShapeId)
  }

  if (arrowsToDelete.length > 0) {
    editor.deleteShapes(arrowsToDelete)
  }
}

function intersectionArea(a: Bounds, b: Bounds) {
  const left = Math.max(a.x, b.x)
  const top = Math.max(a.y, b.y)
  const right = Math.min(a.x + a.w, b.x + b.w)
  const bottom = Math.min(a.y + a.h, b.y + b.h)

  return Math.max(0, right - left) * Math.max(0, bottom - top)
}

function centerDistance(a: Bounds, b: Bounds) {
  const ax = a.x + a.w / 2
  const ay = a.y + a.h / 2
  const bx = b.x + b.w / 2
  const by = b.y + b.h / 2

  return Math.hypot(ax - bx, ay - by)
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result)
        return
      }
      reject(new Error("图片导出失败"))
    }
    reader.onerror = () => reject(reader.error ?? new Error("图片导出失败"))
    reader.readAsDataURL(blob)
  })
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = "anonymous"
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error("圈选区域图片读取失败"))
    image.src = src
  })
}

async function compressReferenceBlob(blob: Blob) {
  if (blob.size <= MAX_REFERENCE_IMAGE_BYTES) return blobToDataUrl(blob)

  const image = await loadImage(URL.createObjectURL(blob))
  try {
    const scale = Math.min(1, MAX_REFERENCE_IMAGE_EDGE / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext("2d")
    if (!context) throw new Error("参考图压缩失败")
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    for (const quality of [0.82, 0.72, 0.62]) {
      const dataUrl = canvas.toDataURL("image/jpeg", quality)
      const estimatedBytes = Math.ceil((dataUrl.length * 3) / 4)
      if (estimatedBytes <= MAX_REFERENCE_IMAGE_BYTES) return dataUrl
    }

    return canvas.toDataURL("image/jpeg", 0.52)
  } finally {
    URL.revokeObjectURL(image.src)
  }
}

async function cropImageRegionToDataUrl(src: string, imageBounds: Bounds, regionBounds: Bounds) {
  const image = await loadImage(src)
  const normalized = normalizeBounds(imageBounds, regionBounds)
  const sourceX = Math.max(0, Math.round(normalized.x * image.naturalWidth))
  const sourceY = Math.max(0, Math.round(normalized.y * image.naturalHeight))
  const sourceWidth = Math.max(1, Math.round(normalized.w * image.naturalWidth))
  const sourceHeight = Math.max(1, Math.round(normalized.h * image.naturalHeight))
  const canvas = document.createElement("canvas")
  canvas.width = sourceWidth
  canvas.height = sourceHeight
  const context = canvas.getContext("2d")
  if (!context) throw new Error("圈选区域图片裁剪失败")

  context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, sourceWidth, sourceHeight)

  return {
    src: canvas.toDataURL("image/png"),
    width: sourceWidth,
    height: sourceHeight,
  }
}

async function exportAnnotatedReferenceImage(editor: Editor, imageId: TLShapeId, annotationIds: TLShapeId[]) {
  const shapeIds = [imageId, ...annotationIds]
  const { blob } = await editor.toImage(shapeIds, {
    format: "png",
    background: true,
    padding: 0,
    pixelRatio: 1.5,
  })

  return compressReferenceBlob(blob)
}

function unionBounds(bounds: Bounds[]) {
  const first = bounds[0]
  if (!first) return null

  const left = Math.min(...bounds.map((bound) => bound.x))
  const top = Math.min(...bounds.map((bound) => bound.y))
  const right = Math.max(...bounds.map((bound) => bound.x + bound.w))
  const bottom = Math.max(...bounds.map((bound) => bound.y + bound.h))

  return { x: left, y: top, w: right - left, h: bottom - top }
}

function getRelatedAnnotationIdsForReference(editor: Editor, imageId: TLShapeId, primaryIds: TLShapeId[]) {
  const primaryBounds = primaryIds
    .map((id) => editor.getShapePageBounds(id))
    .filter((bounds): bounds is NonNullable<typeof bounds> => Boolean(bounds))
    .map(toBounds)
  const searchArea = unionBounds(primaryBounds)
  const expandedSearchArea = searchArea ? expandBounds(searchArea, 80) : null
  const ids = new Set<TLShapeId>(primaryIds)

  if (!expandedSearchArea) return Array.from(ids)

  for (const shape of editor.getCurrentPageShapes()) {
    if (!isCanvasAnnotationShape(shape)) continue
    const target = getGeneratedImageTargetForAnnotation(editor, shape.id as TLShapeId)
    if (!target || target.imageId !== imageId) continue
    const bounds = editor.getShapePageBounds(shape.id)
    if (bounds && intersects(expandedSearchArea, toBounds(bounds))) {
      ids.add(shape.id as TLShapeId)
    }
  }

  return Array.from(ids)
}

function getFeedbackFromAnnotationGroup(editor: Editor, primaryId: TLShapeId, relatedIds: TLShapeId[]) {
  const primaryText = getAnnotationText(editor, primaryId)
  if (primaryText) return primaryText

  const nearbyTexts = relatedIds
    .filter((id) => id !== primaryId)
    .map((id) => getAnnotationText(editor, id))
    .filter(Boolean)

  return nearbyTexts[0] ?? getAnnotationFeedback(editor, primaryId)
}

function getCutoutRegionBounds(editor: Editor, imageId: TLShapeId, annotationId: TLShapeId) {
  const relatedIds = getRelatedAnnotationIdsForReference(editor, imageId, [annotationId])
  const regionBounds = relatedIds
    .filter((id) => !getAnnotationText(editor, id))
    .map((id) => editor.getShapePageBounds(id))
    .filter((bounds): bounds is NonNullable<typeof bounds> => Boolean(bounds))
    .map(toBounds)
  const annotationBounds = editor.getShapePageBounds(annotationId)

  return unionBounds(regionBounds) ?? (annotationBounds ? toBounds(annotationBounds) : null)
}

function classifyAnnotationInstruction(text: string): AnnotationFeedbackItem["taskType"] {
  if (/颜色|色彩|色调|红色|蓝色|绿色|黄色|黑色|白色|紫色|橙色|改红|变红|换色|上色/.test(text)) {
    return "color edit"
  }
  if (/文字|标题|文案|字体|改字|替换文字|改成.*字|改为.*字/.test(text)) {
    return "text replacement"
  }
  if (/改为|修改为|替换为|换成|变成/.test(text)) {
    return "object replacement"
  }
  return "localized edit"
}

function buildUnderstoodAnnotationFeedbackItems(
  editor: Editor,
  imageId: TLShapeId,
  annotations: ResolvedAnnotation[]
): AnnotationFeedbackItem[] {
  const sourceBounds = editor.getShapePageBounds(imageId)
  if (!sourceBounds) return buildAnnotationFeedbackItems(annotations)
  const source = toBounds(sourceBounds)

  return annotations
    .map((annotation, index) => {
      const relatedIds = getRelatedAnnotationIdsForReference(editor, imageId, [annotation.annotationId as TLShapeId])
      const regionBounds = relatedIds
        .filter((id) => id !== annotation.annotationId && !getAnnotationText(editor, id))
        .map((id) => editor.getShapePageBounds(id))
        .filter((bounds): bounds is NonNullable<typeof bounds> => Boolean(bounds))
        .map(toBounds)
      const targetBounds = unionBounds(regionBounds) ?? editor.getShapePageBounds(annotation.annotationId as TLShapeId)
      const normalizedBounds = targetBounds ? normalizeBounds(source, toBounds(targetBounds)) : annotation.bounds
      const label = targetBounds ? getAnnotationLocationLabel(toBounds(targetBounds), source) : annotation.label?.trim() || `标注 ${index + 1}`
      const taskType = classifyAnnotationInstruction(annotation.text)
      const hasExplicitRegion = regionBounds.length > 0

      return {
        label,
        text: annotation.text.trim(),
        bounds: normalizedBounds,
        taskType,
        targetHint: hasExplicitRegion
          ? "目标区域来自用户画出的圈/框/画笔区域，旁边手写文字只是修改指令"
          : "目标区域来自该文字标注所在位置",
      }
    })
    .filter((item) => item.text)
}

function resolveEditRequestSize(source: ImageVersion | undefined, sourceBounds: { w: number; h: number }): CanvasSize {
  const width = source?.width ?? sourceBounds.w
  const height = source?.height ?? sourceBounds.h
  const longEdge = Math.max(width, height)

  if (longEdge >= 1024) {
    return { width, height }
  }

  const scale = 1024 / longEdge
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  }
}

function getCanvasSelection(shape: TLShape): CanvasSelection {
  if (isVideoNodeShape(shape)) {
    return { shapeId: shape.id, kind: "video" }
  }

  if (isImageHolderShape(shape)) {
    return { shapeId: shape.id, kind: "holder" }
  }

  if (isTextNodeShape(shape)) {
    return { shapeId: shape.id, kind: "text" }
  }

  if (shape.type === "image") {
    return {
      shapeId: shape.id,
      versionId: getCanvasImageVersionId(shape),
      kind: "image",
    }
  }

  return { shapeId: shape.id, kind: "other" }
}

function getSelection(editor: Editor): CanvasSelection | null {
  const shape = editor.getOnlySelectedShape()
  return shape ? getCanvasSelection(shape) : null
}

function getAgentSelections(editor: Editor) {
  return editor.getSelectedShapeIds().flatMap((shapeId) => {
    const shape = editor.getShape(shapeId)
    return shape ? [getCanvasSelection(shape)] : []
  })
}

function getLatestImageShapeIdFromHolder(editor: Editor, holderId: TLShapeId) {
  const holder = editor.getShape(holderId)
  const meta = shapeMeta(holder)
  const latestImageShapeId =
    typeof meta.latestImageShapeId === "string" ? (meta.latestImageShapeId as TLShapeId) : null

  if (latestImageShapeId) {
    const latestImage = editor.getShape(latestImageShapeId)
    if (latestImage?.type === "image") return latestImageShapeId
  }

  const childImages = editor
    .getCurrentPageShapes()
    .filter((shape) => shape.type === "image" && shape.parentId === holderId)
    .map((shape) => shape.id as TLShapeId)

  return childImages[childImages.length - 1] ?? null
}

function getCodexSourceImageFromSelection(editor: Editor, selection: CanvasSelection | null) {
  if (!selection) return null

  if (selection.kind === "image") {
    const imageShape = editor.getShape(selection.shapeId as TLShapeId)
    const imageBounds = editor.getShapePageBounds(selection.shapeId as TLShapeId)
    if (!imageShape || imageShape.type !== "image" || !imageBounds) return null
    const meta = shapeMeta(imageShape)

    return {
      imageId: imageShape.id as TLShapeId,
      versionId: typeof meta.versionId === "string" ? meta.versionId : selection.versionId,
      bounds: toBounds(imageBounds),
    }
  }

  if (selection.kind === "holder") {
    const holderShape = editor.getShape(selection.shapeId as TLShapeId)
    const holderBounds = editor.getShapePageBounds(selection.shapeId as TLShapeId)
    const imageId = getLatestImageShapeIdFromHolder(editor, selection.shapeId as TLShapeId)
    if (!holderShape || !holderBounds || !imageId) return null
    const imageShape = editor.getShape(imageId)
    const imageMeta = shapeMeta(imageShape)
    const holderMeta = shapeMeta(holderShape)

    return {
      imageId,
      versionId:
        typeof imageMeta.versionId === "string"
          ? imageMeta.versionId
          : typeof holderMeta.latestVersionId === "string"
            ? holderMeta.latestVersionId
            : undefined,
      bounds: toBounds(holderBounds),
    }
  }

  return null
}

function getGeneratedImageTargetForAnnotation(editor: Editor, annotationId: TLShapeId) {
  const annotationShape = editor.getShape(annotationId)
  const annotationMeta = shapeMeta(annotationShape)
  const sourceShapeId =
    typeof annotationMeta.sourceShapeId === "string" ? (annotationMeta.sourceShapeId as TLShapeId) : null

  if (sourceShapeId) {
    const sourceShape = editor.getShape(sourceShapeId)
    const sourceMeta = shapeMeta(sourceShape)
    const annotationBounds = editor.getShapePageBounds(annotationId)
    if (sourceShape?.type === "image" && annotationBounds && getImageShapeSource(editor, sourceShape.id as TLShapeId)) {
      return {
        imageId: sourceShape.id as TLShapeId,
        versionId: typeof sourceMeta.versionId === "string" ? sourceMeta.versionId : externalVersionIdForShape(sourceShape.id),
        annotationBounds: toBounds(annotationBounds),
      }
    }
  }

  const annotationBounds = editor.getShapePageBounds(annotationId)
  if (!annotationBounds) return null
  const searchArea = expandBounds(toBounds(annotationBounds), 120)

  const imageCandidates = editor
    .getCurrentPageShapes()
    .map((shape) => {
      if (shape.type !== "image" || !getImageShapeSource(editor, shape.id as TLShapeId)) return null
      const imageBounds = editor.getShapePageBounds(shape.id)
      if (!imageBounds) return null
      const bounds = toBounds(imageBounds)
      if (!intersects(searchArea, bounds)) return null

      return {
        shape,
        bounds,
        overlap: intersectionArea(searchArea, bounds),
        distance: centerDistance(toBounds(annotationBounds), bounds),
      }
    })
    .filter((candidate): candidate is NonNullable<typeof candidate> => Boolean(candidate))
    .sort((a, b) => {
      const overlapDifference = b.overlap - a.overlap
      if (Math.abs(overlapDifference) > 1) return overlapDifference
      return a.distance - b.distance
    })

  const image = imageCandidates[0]?.shape

  if (!image) return null
  const meta = shapeMeta(image)
  const versionId = typeof meta.versionId === "string" ? meta.versionId : externalVersionIdForShape(image.id)

  return {
    imageId: image.id as TLShapeId,
    versionId,
    annotationBounds: toBounds(annotationBounds),
  }
}

function getAnnotationText(editor: Editor, annotationId: TLShapeId) {
  const shape = editor.getShape(annotationId)
  if (!shape) return ""

  const text = editor.getShapeUtil(shape).getText(shape)?.trim()
  return text || ""
}

function getAnnotationFeedback(editor: Editor, annotationId: TLShapeId) {
  return getAnnotationText(editor, annotationId) || "根据画布标注区域优化图片"
}

function getAnnotationLocationLabel(annotationBounds: Bounds, sourceBounds: Bounds) {
  const centerX = annotationBounds.x + annotationBounds.w / 2
  const centerY = annotationBounds.y + annotationBounds.h / 2
  const horizontal =
    centerX < sourceBounds.x + sourceBounds.w / 3
      ? "左"
      : centerX > sourceBounds.x + (sourceBounds.w * 2) / 3
        ? "右"
        : "中"
  const vertical =
    centerY < sourceBounds.y + sourceBounds.h / 3
      ? "上"
      : centerY > sourceBounds.y + (sourceBounds.h * 2) / 3
        ? "下"
        : "中"

  if (horizontal === "中" && vertical === "中") return "中间区域"
  if (horizontal === "中") return `${vertical}方区域`
  if (vertical === "中") return `${horizontal}侧区域`
  return `${vertical}${horizontal}区域`
}

function resolveAnnotationForGeneration(editor: Editor, annotationId: TLShapeId): ResolvedAnnotation | null {
  const target = getGeneratedImageTargetForAnnotation(editor, annotationId)
  if (!target) return null
  const sourceBounds = editor.getShapePageBounds(target.imageId)
  if (!sourceBounds) return null

  return {
    annotationId,
    imageId: target.imageId,
    versionId: target.versionId,
    text: getAnnotationText(editor, annotationId),
    label: getAnnotationLocationLabel(target.annotationBounds, toBounds(sourceBounds)),
    bounds: normalizeBounds(toBounds(sourceBounds), target.annotationBounds),
  }
}

function getImageAnnotationsForGeneration(editor: Editor, imageId: TLShapeId) {
  return editor
    .getCurrentPageShapes()
    .filter((shape) => isCanvasAnnotationShape(shape))
    .map((shape) => resolveAnnotationForGeneration(editor, shape.id as TLShapeId))
    .filter((annotation): annotation is ResolvedAnnotation => {
      return annotation !== null && annotation.imageId === imageId && annotation.text.trim().length > 0
    })
}

function getPromptFromSelectedAnnotationShapes(editor: Editor, shapeIds: string[]) {
  return shapeIds
    .map((id) => {
      const shape = editor.getShape(id as TLShapeId)
      if (!shape || !isCanvasAnnotationShape(shape)) return ""
      return getAnnotationText(editor, shape.id as TLShapeId)
    })
    .filter(Boolean)
    .join("\n")
    .trim()
}

const extensionFromSrc = (src: string) => {
  if (src.startsWith("data:image/svg+xml") || src.endsWith(".svg")) return "svg"
  if (src.startsWith("data:image/webp") || src.endsWith(".webp")) return "webp"
  if (src.startsWith("data:image/jpeg") || src.endsWith(".jpg") || src.endsWith(".jpeg")) return "jpg"
  return "png"
}

const mimeFromSrc = (src: string) => {
  if (src.startsWith("data:image/svg+xml") || src.endsWith(".svg")) return "image/svg+xml"
  if (src.startsWith("data:image/webp") || src.endsWith(".webp")) return "image/webp"
  if (src.startsWith("data:image/jpeg") || src.endsWith(".jpg") || src.endsWith(".jpeg")) return "image/jpeg"
  return "image/png"
}

function createImageShape(
  editor: Editor,
  version: ImageVersion,
  bounds: Bounds,
  options: {
    parentId?: TLShapeId
    mediaInset?: number
  } = {}
) {
  const mediaBounds = options.parentId
    ? insetCanvasMediaBounds(bounds, options.mediaInset)
    : bounds
  const assetId = AssetRecordType.createId()
  const shapeId = createShapeId()
  const extension = extensionFromSrc(version.src)

  editor.createAssets([
    {
      id: assetId,
      typeName: "asset",
      type: "image",
      props: {
        w: version.width,
        h: version.height,
        name: `${version.versionId}.${extension}`,
        isAnimated: false,
        mimeType: mimeFromSrc(version.src),
        src: version.src,
      },
      meta: {
        asuiNode: "image-asset",
        asuiMetaVersion: ASUI_META_VERSION,
        versionId: version.versionId,
      },
    },
  ])

  editor.createShape({
    id: shapeId,
    type: "image",
    x: mediaBounds.x,
    y: mediaBounds.y,
    parentId: options.parentId,
    props: {
      w: mediaBounds.w,
      h: mediaBounds.h,
      playing: false,
      url: "",
      assetId,
      crop: null,
      flipX: false,
      flipY: false,
      altText: version.prompt,
    },
    meta: {
      kind: "generated-image",
      asuiNode: "generated-image",
      asuiMetaVersion: ASUI_META_VERSION,
      versionId: version.versionId,
      parentVersionId: version.parentVersionId ?? null,
    },
  })

  return shapeId
}

function attachVersionLinkToImage(
  editor: Editor,
  imageId: TLShapeId,
  sourceShapeId: TLShapeId,
  sourceAnnotationIds?: Array<string | TLShapeId>
) {
  const imageShape = editor.getShape(imageId)
  if (!imageShape) return

  editor.updateShape({
    id: imageId,
    type: imageShape.type,
    meta: {
      ...imageShape.meta,
      sourceShapeId,
      sourceAnnotationIds: sourceAnnotationIds ?? [],
    },
  })
}

function findImageShapeByVersionId(editor: Editor, versionId?: string) {
  if (!versionId) return null

  const shape = editor.getCurrentPageShapes().find((shape) => {
    const meta = shapeMeta(shape)
    return shape.type === "image" && meta.versionId === versionId
  })

  return shape?.id as TLShapeId | null
}

function createImageHolderWithImage(
  editor: Editor,
  version: ImageVersion,
  bounds: Bounds,
  options: { mediaInset?: number } = {}
) {
  const holderId = createShapeId()

  editor.createShape({
    id: holderId,
    type: "frame",
    x: bounds.x,
    y: bounds.y,
    props: {
      w: bounds.w,
      h: bounds.h,
      name: IMAGE_CANVAS_NAME,
      color: "blue",
    },
    meta: {
      kind: "image-holder",
      asuiNode: "image-holder",
      asuiMetaVersion: ASUI_META_VERSION,
      size: { width: Math.round(bounds.w), height: Math.round(bounds.h) },
      sizePreset: "custom",
      layoutMode: "manual",
      latestVersionId: version.versionId,
    },
  })

  const imageId = createImageShape(
    editor,
    version,
    {
      x: 0,
      y: 0,
      w: bounds.w,
      h: bounds.h,
    },
    { parentId: holderId, mediaInset: options.mediaInset }
  )
  const holderShape = editor.getShape(holderId)
  if (holderShape) {
    editor.updateShape({
      id: holderId,
      type: holderShape.type,
      meta: {
        ...holderShape.meta,
        latestImageShapeId: imageId,
      },
    })
  }

  return { holderId, imageId }
}

function createVideoShape(
  editor: Editor,
  {
    src,
    prompt,
    bounds,
    parentId,
    taskId,
  }: {
    src: string
    prompt: string
    bounds: Bounds
    parentId?: TLShapeId
    taskId?: string
  }
) {
  const mediaBounds = parentId ? insetCanvasMediaBounds(bounds) : bounds
  const assetId = AssetRecordType.createId()
  const shapeId = createShapeId()

  editor.createAssets([
    {
      id: assetId,
      typeName: "asset",
      type: "video",
      props: {
        w: Math.round(bounds.w),
        h: Math.round(bounds.h),
        name: `${taskId ?? shapeId}.mp4`,
        isAnimated: true,
        mimeType: "video/mp4",
        src,
      },
      meta: {
        asuiNode: "video-asset",
        asuiMetaVersion: ASUI_META_VERSION,
        taskId: taskId ?? null,
      },
    },
  ])

  editor.createShape({
    id: shapeId,
    type: "video",
    x: mediaBounds.x,
    y: mediaBounds.y,
    parentId,
    props: {
      w: mediaBounds.w,
      h: mediaBounds.h,
      time: 0,
      playing: true,
      autoplay: true,
      url: "",
      assetId,
      altText: prompt,
    },
    meta: {
      kind: "generated-video",
      asuiNode: "generated-video",
      asuiMetaVersion: ASUI_META_VERSION,
      taskId: taskId ?? null,
    },
  })

  void persistVideoToWorkspace(src, taskId ?? shapeId).catch(() => undefined)

  return shapeId
}

function syncGeneratedMediaToCanvasFrame(
  editor: Editor,
  frameId: TLShapeId,
  size: CanvasSize
) {
  const mediaBounds = insetCanvasMediaBounds({
    x: 0,
    y: 0,
    w: size.width,
    h: size.height,
  })

  for (const childId of editor.getSortedChildIdsForParent(frameId)) {
    const child = editor.getShape(childId)
    const meta = shapeMeta(child)
    const isGeneratedImage =
      child?.type === "image" &&
      (meta.kind === "generated-image" || meta.asuiNode === "generated-image")
    const isGeneratedVideo =
      child?.type === "video" &&
      (meta.kind === "generated-video" || meta.asuiNode === "generated-video")
    if (!child || (!isGeneratedImage && !isGeneratedVideo)) continue

    editor.updateShape({
      id: child.id,
      type: child.type,
      x: mediaBounds.x,
      y: mediaBounds.y,
      props: {
        w: mediaBounds.w,
        h: mediaBounds.h,
      },
    })
  }
}

function syncAllGeneratedMediaToCanvasFrames(editor: Editor) {
  for (const shape of editor.getCurrentPageShapes()) {
    if (
      shape.type !== "frame" ||
      (!isImageHolderShape(shape) && !isVideoNodeShape(shape))
    ) {
      continue
    }

    syncGeneratedMediaToCanvasFrame(editor, shape.id as TLShapeId, {
      width: shape.props.w,
      height: shape.props.h,
    })
  }
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`无法读取图片：${file.name}`))
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error(`无法读取图片：${file.name}`))
        return
      }
      resolve(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

function readImageDimensions(src: string) {
  return new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      resolve({
        width: Math.max(1, image.naturalWidth),
        height: Math.max(1, image.naturalHeight),
      })
    }
    image.onerror = () => reject(new Error("无法识别图片尺寸"))
    image.src = src
  })
}

async function createImportedImageVersion(file: File): Promise<ImageVersion> {
  const src = await readFileAsDataUrl(file)
  const dimensions = await readImageDimensions(src)
  const version: ImageVersion = {
    versionId: `imported-${crypto.randomUUID()}`,
    prompt: file.name ? `导入图片：${file.name}` : "导入图片",
    src,
    width: dimensions.width,
    height: dimensions.height,
    createdAt: new Date().toISOString(),
  }

  try {
    return await persistImageVersion(version)
  } catch {
    return version
  }
}

function rootCanvasObstacles(editor: Editor) {
  return editor.getCurrentPageShapes().flatMap((shape) => {
    if (String(shape.parentId).startsWith("shape:")) return []
    const bounds = editor.getShapePageBounds(shape.id)
    return bounds ? [toBounds(bounds)] : []
  })
}

async function importImageFilesIntoCanvas(
  editor: Editor,
  files: File[],
  point?: { x: number; y: number }
) {
  const anchorPoint = point ?? editor.getViewportPageBounds().center
  const obstacles = rootCanvasObstacles(editor)
  const holderIds: TLShapeId[] = []
  const versions: ImageVersion[] = []

  for (const [index, file] of files.entries()) {
    const version = await createImportedImageVersion(file)
    const canvasSize = fitImportedImageCanvasSize({
      width: version.width,
      height: version.height,
    })
    const desiredBounds: Bounds = {
      x: anchorPoint.x - canvasSize.width / 2 + index * 28,
      y: anchorPoint.y - canvasSize.height / 2 + index * 28,
      w: canvasSize.width,
      h: canvasSize.height,
    }
    const hasCollision = obstacles.some((obstacle) =>
      intersects(expandBounds(desiredBounds, 20), obstacle)
    )
    const bounds = hasCollision
      ? findClearPlacement({
          anchor: desiredBounds,
          width: desiredBounds.w,
          height: desiredBounds.h,
          obstacles,
          margin: 40,
        })
      : desiredBounds
    const { holderId } = createImageHolderWithImage(editor, version, bounds)
    holderIds.push(holderId)
    versions.push(version)
    obstacles.push(bounds)
  }

  if (holderIds.length > 0) editor.select(...holderIds)
  return versions
}

function wrapLooseImageInCanvas(editor: Editor, imageShape: TLImageShape) {
  const pageBounds = editor.getShapePageBounds(imageShape.id)
  if (!pageBounds) return null
  const bounds = toBounds(pageBounds)
  const holderId = createShapeId()

  editor.createShape({
    id: holderId,
    type: "frame",
    x: bounds.x,
    y: bounds.y,
    props: {
      w: bounds.w,
      h: bounds.h,
      name: IMAGE_CANVAS_NAME,
      color: "blue",
    },
    meta: {
      kind: "image-holder",
      asuiNode: "image-holder",
      asuiMetaVersion: ASUI_META_VERSION,
      size: { width: Math.round(bounds.w), height: Math.round(bounds.h) },
      sizePreset: "custom",
      layoutMode: "manual",
      latestVersionId: getCanvasImageVersionId(imageShape),
      latestImageShapeId: imageShape.id,
    },
  })
  editor.reparentShapes([imageShape.id], holderId)
  const mediaBounds = insetCanvasMediaBounds({ x: 0, y: 0, w: bounds.w, h: bounds.h })
  editor.updateShape({
    id: imageShape.id,
    type: "image",
    x: mediaBounds.x,
    y: mediaBounds.y,
    props: {
      w: mediaBounds.w,
      h: mediaBounds.h,
    },
    meta: {
      ...imageShape.meta,
      kind: "generated-image",
      asuiNode: "generated-image",
      asuiMetaVersion: ASUI_META_VERSION,
      versionId: getCanvasImageVersionId(imageShape),
    },
  })
  return holderId
}

async function persistLooseImageAsset(editor: Editor, imageShape: TLImageShape) {
  const assetId = imageShape.props.assetId
  if (!assetId) return
  const asset = editor.getAsset(assetId)
  if (asset?.type !== "image") return
  const currentSrc = asset.props.src
  if (!currentSrc || /^https?:\/\//.test(currentSrc) || currentSrc.startsWith("/canvas-assets/")) {
    return
  }

  const resolvedSrc = await editor.resolveAssetUrl(assetId, {
    shouldResolveToOriginal: true,
  })
  if (!resolvedSrc) return
  const response = await fetch(resolvedSrc)
  if (!response.ok) return
  const blob = await response.blob()
  const dataSrc = await readFileAsDataUrl(
    new File([blob], asset.props.name || "imported-image", {
      type: blob.type || asset.props.mimeType || undefined,
    })
  )
  const localVersion: ImageVersion = {
    versionId: getCanvasImageVersionId(imageShape),
    prompt: imageShape.props.altText || asset.props.name || "导入图片",
    src: dataSrc,
    width: asset.props.w,
    height: asset.props.h,
    createdAt: new Date().toISOString(),
  }
  let version = localVersion
  try {
    version = await persistImageVersion(localVersion)
  } catch {
    // Keep a browser-readable source even when local asset persistence is unavailable.
  }
  editor.updateAssets([
    {
      ...asset,
      props: { ...asset.props, src: version.src },
      meta: {
        ...asset.meta,
        asuiNode: "image-asset",
        asuiMetaVersion: ASUI_META_VERSION,
        versionId: version.versionId,
      },
    },
  ])
}

function migrateLooseImportedImages(editor: Editor) {
  const looseImages = editor.getCurrentPageShapes().filter(
    (shape): shape is TLImageShape => {
      if (shape.type !== "image" || String(shape.parentId).startsWith("shape:")) {
        return false
      }
      const meta = shapeMeta(shape)
      return meta.kind !== "generated-image" && meta.asuiNode !== "generated-image"
    }
  )

  for (const imageShape of looseImages) {
    wrapLooseImageInCanvas(editor, imageShape)
    void persistLooseImageAsset(editor, imageShape)
  }
}

async function generateImageVersion({
  prompt,
  feedback,
  feedbackItems,
  parentVersionId,
  bounds,
  requestSize,
  sourceImageSrc,
  referenceImageSrcs,
  modelId,
  quality,
  signal,
}: {
  prompt: string
  feedback?: string
  feedbackItems?: AnnotationFeedbackItem[]
  parentVersionId?: string
  bounds: Bounds
  requestSize?: CanvasSize
  sourceImageSrc?: string
  referenceImageSrcs?: string[]
  modelId?: string
  quality?: ImageQuality
  /** Aborts the request when the user stops the run. */
  signal?: AbortSignal
}) {
  const apiConfig = readApiConfigFromSession()

  if (!apiConfig.baseUrl.trim() || !apiConfig.imageConfigured) {
    const localFeedback = feedbackItems?.length
      ? feedbackItems.map((item, index) => `${index + 1}. ${item.label}: ${item.text}`).join("\n")
      : feedback
    return generatePoster({ prompt, feedback: localFeedback, parentVersionId })
  }

  const response = await fetch("/api/images/generate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: modelId?.trim() || apiConfig.model,
      prompt,
      feedback,
      feedbackItems,
      parentVersionId,
      sourceImageSrc,
      referenceImageSrcs,
      width: requestSize?.width ?? bounds.w,
      height: requestSize?.height ?? bounds.h,
      quality,
    }),
    signal,
  })

  const payload = (await response.json().catch(() => ({}))) as {
    version?: ImageVersion
    error?: string
    debug?: {
      model?: string
      hasSourceImage?: boolean
      promptPreview?: string
      feedbackPreview?: string
    }
  }

  if (!response.ok || !payload.version) {
    const debugHints = payload.debug
      ? [
          `模型：${payload.debug.model ?? "未知"}`,
          `参考图：${payload.debug.hasSourceImage ? "已发送" : "未发送"}`,
          payload.debug.feedbackPreview ? `标注摘要：${payload.debug.feedbackPreview}` : "",
        ]
          .filter(Boolean)
          .join("；")
      : ""
    throw new GenerationRequestError(
      `${payload.error ?? "图片生成失败"}${debugHints ? `\n诊断：${debugHints}` : ""}`,
      response.status
    )
  }

  return payload.version
}

async function generateVideoResult({
  prompt,
  sourceImageSrc,
  referenceAssets,
  durationSeconds,
  resolution,
  modelId,
}: {
  prompt: string
  sourceImageSrc?: string
  referenceAssets: ReferenceImage[]
  durationSeconds: number
  resolution: VideoResolution
  modelId: string
}) {
  const apiConfig = readApiConfigFromSession()
  const createResponse = await fetch("/api/videos/generate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      videoModel: modelId.trim() || apiConfig.videoModel,
      action: "create",
      prompt,
      sourceImageSrc,
      referenceAssets,
      durationSeconds,
      resolution,
    }),
  })
  const createPayload = (await createResponse.json().catch(() => ({}))) as {
    task?: {
      taskId: string
      status?: string
    }
    error?: string
  }
  if (!createResponse.ok || !createPayload.task?.taskId) {
    throw new GenerationRequestError(
      createPayload.error ?? "视频任务创建失败",
      createResponse.status
    )
  }

  return {
    taskId: createPayload.task.taskId,
    poll: () => pollVideoTaskResult({
      taskId: createPayload.task!.taskId,
      durationSeconds,
      resolution,
      modelId,
    }),
  }
}

async function pollVideoTaskResult({
  taskId,
  durationSeconds,
  resolution,
  modelId,
}: {
  taskId: string
  durationSeconds: number
  resolution: VideoResolution
  modelId: string
}) {
  const apiConfig = readApiConfigFromSession()
  let response: Response
  try {
    response = await fetch("/api/videos/generate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        videoModel: modelId.trim() || apiConfig.videoModel,
        action: "poll",
        taskId,
        durationSeconds,
        resolution,
      }),
    })
  } catch {
    return {
      video: null,
      status: "network-retry",
      statusText: "连接重试中",
    }
  }
  const payload = (await response.json().catch(() => ({}))) as {
    video?: {
      src: string
      taskId?: string
      status?: string
    }
    task?: {
      taskId: string
      status?: string
      statusText?: string
    }
    error?: string
  }
  if (!response.ok) {
    throw new GenerationRequestError(payload.error ?? "视频任务查询失败", response.status)
  }
  if (payload.video?.src) {
    return {
      video: payload.video,
      status: payload.video.status ?? "succeeded",
      statusText: "视频已生成",
    }
  }
  return {
    video: null,
    status: payload.task?.status ?? "running",
    statusText: payload.task?.statusText ?? `任务状态：${payload.task?.status ?? "running"}`,
  }
}

function formatVideoGenerationError(error: unknown) {
  const message = error instanceof Error ? error.message : "视频生成失败"
  const requestId = /request id[:：]\s*([a-zA-Z0-9_-]+)/i.exec(message)?.[1]
  const suffix = requestId ? ` 请求 ID：${requestId}` : ""

  if (/real person|person|human/i.test(message)) {
    return `视频模型拒绝了这次生成：参考图可能包含真实人物。可以换成非真人图、卡通图，或去掉人物参考后再试。${suffix}`
  }

  if (/copyright|intellectual property|trademark|brand/i.test(message)) {
    return `视频模型拒绝了这次生成：输出视频可能涉及版权、品牌或 IP 限制。建议换成原创素材，或去掉明显品牌、游戏界面、影视/动漫角色等参考后再试。${suffix}`
  }

  if (/safety|policy|rejected|blocked/i.test(message)) {
    return `视频模型安全系统拒绝了这次生成。请检查参考图和提示词后重试。${suffix}`
  }

  // Content refusals are handled above; everything else is a transport or
  // configuration failure, so say which one and what to do about it.
  const failure = classifyThrownGenerationFailure(error)
  return `${failure.message}\n${failure.nextStep}${suffix}`
}

async function generateCutoutVersion({
  imageSrc,
  width,
  height,
}: {
  imageSrc: string
  width: number
  height: number
}) {
  const response = await fetch("/api/cutout", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      imageSrc,
      width,
      height,
    }),
  })
  const payload = (await response.json().catch(() => ({}))) as {
    version?: ImageVersion
    error?: string
  }

  if (!response.ok || !payload.version) {
    throw new Error(payload.error ?? "抠图失败")
  }

  return payload.version
}

function getImageShapeSource(editor: Editor, shapeId: TLShapeId) {
  const shape = editor.getShape(shapeId)
  if (!shape || shape.type !== "image") return null

  const assetId = shape.props.assetId
  if (!assetId) return null

  const asset = editor.getAsset(assetId)
  return asset?.type === "image" ? asset.props.src : null
}

function getSlicingTarget(editor: Editor) {
  const selectedShape = editor.getOnlySelectedShape()
  if (!selectedShape) return null

  const holder = isImageHolderShape(selectedShape)
    ? selectedShape
    : selectedShape.type === "image"
      ? editor.getShape(selectedShape.parentId as TLShapeId)
      : null
  if (!holder || !isImageHolderShape(holder)) return null

  const sourceImageId = getLatestImageShapeIdFromHolder(editor, holder.id as TLShapeId)
  if (!sourceImageId) return null
  const sourceImage = editor.getShape<TLImageShape>(sourceImageId)
  const sourceImageSrc = getImageShapeSource(editor, sourceImageId)
  if (!sourceImage || !sourceImageSrc || !sourceImage.props.assetId) return null
  const asset = editor.getAsset(sourceImage.props.assetId)
  if (!asset || asset.type !== "image") return null

  return {
    sourceHolderId: holder.id as TLShapeId,
    sourceImageId,
    sourceVersionId: getCanvasImageVersionId(sourceImage),
    sourceImageSrc,
    sourceWidth: Math.max(1, Math.round(asset.props.w)),
    sourceHeight: Math.max(1, Math.round(asset.props.h)),
  }
}

function getSliceResultHolders(editor: Editor, sourceHolderId: TLShapeId) {
  return editor.getCurrentPageShapes().filter(
    (shape): shape is TLFrameShape =>
      shape.type === "frame" &&
      isImageHolderShape(shape) &&
      shapeMeta(shape).sourceSliceHolderId === sourceHolderId
  )
}

const SLICE_DISPLAY_LAYOUT_VERSION = 2

function migrateSliceResultDisplaySizes(editor: Editor) {
  for (const holder of editor.getCurrentPageShapes()) {
    if (holder.type !== "frame" || !isImageHolderShape(holder)) continue
    const holderMeta = shapeMeta(holder)
    if (holderMeta.sliceDisplayLayoutVersion === SLICE_DISPLAY_LAYOUT_VERSION) continue
    const parsedMetadata = sliceMetadataSchema.safeParse(holderMeta.sliceMetadata)
    if (!parsedMetadata.success) continue

    const metadata = parsedMetadata.data
    const sourceImage = editor.getShape(metadata.sourceImageId as TLShapeId)
    const imageId = getLatestImageShapeIdFromHolder(editor, holder.id)
    const image = imageId ? editor.getShape(imageId) : null
    if (sourceImage?.type !== "image" || image?.type !== "image") continue

    const size = getSliceDisplaySize(
      metadata.sourceRect,
      { w: sourceImage.props.w, h: sourceImage.props.h },
      metadata.sourceImageSize
    )
    editor.updateShape({
      id: holder.id,
      type: "frame",
      props: { w: size.width, h: size.height },
      meta: {
        ...holder.meta,
        size: { width: size.width, height: size.height },
        sliceDisplayLayoutVersion: SLICE_DISPLAY_LAYOUT_VERSION,
      },
    })
    editor.updateShape({
      id: image.id,
      type: "image",
      x: 0,
      y: 0,
      props: { w: size.width, h: size.height },
    })
  }
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

/**
 * The generated media inside a node frame, or the shape itself when the node
 * id already points at one. Node resizing only rewrites `w`/`h` here, so this
 * shape's asset still holds the file at its generated resolution.
 */
function findGeneratedMediaShape(editor: Editor, nodeId: TLShapeId) {
  const shape = editor.getShape(nodeId)
  if (!shape) return null
  if (shape.type === "image" || shape.type === "video") return shape

  const children = editor.getSortedChildIdsForParent(nodeId)
  let fallback: TLShape | null = null
  for (const childId of children) {
    const child = editor.getShape(childId)
    if (child?.type !== "image" && child?.type !== "video") continue
    const meta = shapeMeta(child)
    if (
      meta.kind === "generated-image" ||
      meta.asuiNode === "generated-image" ||
      meta.kind === "generated-video" ||
      meta.asuiNode === "generated-video"
    ) {
      fallback = child
    } else if (!fallback) {
      fallback = child
    }
  }
  return fallback
}

function downloadFileNameFor(kind: "image" | "video", mimeType: string) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const extension = mimeType.split("/")[1]?.split(";")[0] || (kind === "video" ? "mp4" : "png")
  return `lhy-canvas-${kind}-${stamp}.${extension}`
}

/**
 * Saves the node's media at the resolution it was generated at.
 *
 * `shouldResolveToOriginal` is what makes this the source file rather than the
 * downscaled copy tldraw keeps for canvas rendering — the node's on-canvas size
 * never enters into it.
 */
async function downloadGeneratedNodeMedia(editor: Editor, nodeId: TLShapeId) {
  const shape = findGeneratedMediaShape(editor, nodeId)
  if (!shape || (shape.type !== "image" && shape.type !== "video")) {
    throw new Error("这个节点还没有可下载的生成结果")
  }

  const assetId = (shape.props as { assetId?: TLAssetId | null }).assetId
  const asset = assetId ? editor.getAsset(assetId) : null
  if (!asset) throw new Error("找不到这个节点的原始文件")

  const url = await editor.resolveAssetUrl(asset.id, { shouldResolveToOriginal: true })
  if (!url) throw new Error("无法解析原始文件地址")

  const response = await fetch(url)
  if (!response.ok) throw new Error(`原始文件读取失败：${response.status}`)
  const blob = await response.blob()

  const kind = shape.type === "video" ? "video" : "image"
  triggerBlobDownload(blob, downloadFileNameFor(kind, blob.type))
  return kind
}

/**
 * The node kinds a person searches by.
 *
 * The canvas stores an image holder, its child image and its asset as three
 * shapes; a search that returned all three would show the same thing three
 * times. Only the outer node carries a kind here, so each thing on the canvas
 * appears once.
 */
const SEARCHABLE_NODE_KINDS: Record<string, SearchableNodeKind> = {
  "image-holder": "image",
  "video-node": "video",
  "text-node": "text",
  "script-node": "script",
  "agent-prompt": "text",
}

function searchableNodeText(shape: TLShape) {
  const meta = shapeMeta(shape)
  const fields = [meta.content, meta.prompt, (shape.props as { altText?: string }).altText]
  for (const field of fields) {
    if (typeof field === "string" && field.trim()) return field.trim()
  }
  return ""
}

/**
 * Everything on the current page that a search can turn up.
 *
 * Annotations are included because "which note said that" is one of the things
 * hardest to find by eye once a canvas is full.
 */
function getSearchableNodes(editor: Editor): SearchableNode[] {
  const nodes: SearchableNode[] = []
  for (const shape of editor.getCurrentPageShapes()) {
    const meta = shapeMeta(shape)
    const asuiNode = typeof meta.asuiNode === "string" ? meta.asuiNode : ""
    const kind: SearchableNodeKind | undefined = isCanvasAnnotationShape(shape)
      ? "annotation"
      : SEARCHABLE_NODE_KINDS[asuiNode]
    if (!kind) continue

    const bounds = editor.getShapePageBounds(shape.id)
    const media = findGeneratedMediaShape(editor, shape.id)
    nodes.push({
      nodeId: shape.id,
      kind,
      text: searchableNodeText(shape) || (media ? searchableNodeText(media) : ""),
      ...(bounds ? { bounds: { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h } } : {}),
      // Only the kinds that produce media can be "not ready"; a text node is
      // finished the moment it has text.
      ready: kind === "image" || kind === "video" ? Boolean(media) : true,
    })
  }
  return nodes
}

/**
 * Describe every selected shape for the bulk-export planner.
 *
 * Everything selected is described, including the shapes that cannot be
 * exported: the planner reports those as skipped with a reason, and dropping
 * them here would turn "12 selected, 9 exported" back into a silent nine.
 */
function getBulkExportCandidates(editor: Editor): BulkExportCandidate[] {
  return editor.getSelectedShapeIds().map((shapeId) => {
    const media = findGeneratedMediaShape(editor, shapeId)
    const bounds = editor.getShapePageBounds(shapeId)
    const kind = media?.type === "video" ? "video" : media?.type === "image" ? "image" : null
    const assetId = media
      ? (media.props as { assetId?: TLAssetId | null }).assetId ?? null
      : null
    const asset = assetId ? editor.getAsset(assetId) : null
    const altText = (media?.props as { altText?: string } | undefined)?.altText
    // Read structurally: `getAsset` can also hand back a bookmark asset,
    // whose props carry neither of these.
    const assetProps = asset?.props as
      | { mimeType?: string | null; fileSize?: number }
      | undefined
    const fileSize = assetProps?.fileSize

    return {
      nodeId: shapeId,
      kind,
      // Without an asset there is nothing to read, whatever the shape claims.
      ready: Boolean(asset),
      ...(bounds ? { x: bounds.x, y: bounds.y } : {}),
      ...(typeof altText === "string" && altText.trim() ? { label: altText } : {}),
      ...(assetProps?.mimeType ? { mimeType: assetProps.mimeType } : {}),
      ...(typeof fileSize === "number" && Number.isFinite(fileSize) ? { bytes: fileSize } : {}),
    }
  })
}

/**
 * Read one node's media at the resolution it was generated at.
 *
 * `shouldResolveToOriginal` is what makes this the source file rather than the
 * downscaled copy tldraw keeps for canvas rendering — the same rule the
 * single-node download follows.
 */
async function readBulkExportBytes(editor: Editor, file: BulkExportFile) {
  const shape = findGeneratedMediaShape(editor, file.nodeId as TLShapeId)
  if (!shape || (shape.type !== "image" && shape.type !== "video")) {
    throw new Error("这个节点已经没有可导出的结果")
  }
  const assetId = (shape.props as { assetId?: TLAssetId | null }).assetId
  const asset = assetId ? editor.getAsset(assetId) : null
  if (!asset) throw new Error("找不到这个节点的原始文件")

  const url = await editor.resolveAssetUrl(asset.id, { shouldResolveToOriginal: true })
  if (!url) throw new Error("无法解析原始文件地址")

  const response = await fetch(url)
  if (!response.ok) throw new Error(`原始文件读取失败：${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

function getVideoShapeSource(editor: Editor, shapeId: TLShapeId) {
  const shape = editor.getShape(shapeId)
  if (!shape || shape.type !== "video") return null

  const assetId = shape.props.assetId
  if (!assetId) return null

  const asset = editor.getAsset(assetId)
  return asset?.type === "video" ? asset.props.src : null
}

function getStringMetaValue(meta: Record<string, unknown>, key: string) {
  const value = meta[key]
  return typeof value === "string" && value.trim() ? value : undefined
}

function getStringArrayMetaValue(meta: Record<string, unknown>, key: string) {
  const value = meta[key]
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is string =>
      typeof item === "string" && item.trim().length > 0
  )
}

function getContextReferenceIds(meta: Record<string, unknown>) {
  return Array.from(
    new Set([
      ...getStringArrayMetaValue(meta, "referenceIds"),
      ...getStringArrayMetaValue(meta, "referenceShapeIds"),
    ])
  )
}

function getContextNodeKind(shape: TLShape): CanvasContextInputNode["kind"] {
  if (isCanvasAnnotationShape(shape)) return "annotation"
  if (isImageHolderShape(shape)) return "holder"
  if (isVideoNodeShape(shape) || shape.type === "video") return "video"
  if (shape.type === "image") return "image"
  return "other"
}

function getContextNodeMedia(
  editor: Editor,
  shape: TLShape,
  bounds: Bounds
): CanvasContextInputMedia | undefined {
  const meta = shapeMeta(shape)

  if (shape.type === "image") {
    const src = getImageShapeSource(editor, shape.id as TLShapeId)
    if (!src) return undefined
    return {
      mediaType: "image",
      src,
      mimeType: mimeFromSrc(src),
      width: Math.max(1, Math.round(bounds.w)),
      height: Math.max(1, Math.round(bounds.h)),
    }
  }

  if (shape.type === "video") {
    const src = getVideoShapeSource(editor, shape.id as TLShapeId)
    if (!src) return undefined
    return {
      mediaType: "video",
      src,
      mimeType: "video/mp4",
      width: Math.max(1, Math.round(bounds.w)),
      height: Math.max(1, Math.round(bounds.h)),
    }
  }

  if (isVideoNodeShape(shape)) {
    const latestVideoShapeId = getStringMetaValue(meta, "latestVideoShapeId")
    const src =
      getStringMetaValue(meta, "videoSrc") ??
      (latestVideoShapeId
        ? getVideoShapeSource(editor, latestVideoShapeId as TLShapeId)
        : null)
    if (!src) return undefined
    return {
      mediaType: "video",
      src,
      mimeType: "video/mp4",
      width: Math.max(1, Math.round(bounds.w)),
      height: Math.max(1, Math.round(bounds.h)),
    }
  }

  return undefined
}

type ExportAgentCanvasContextOptions = {
  scope?: CanvasContextScope
  selection?: CanvasSelection | null
  selections?: CanvasSelection[]
  snapshotId?: string
  createdAt?: string
}

function getAgentContextNodeId(editor: Editor, selection: CanvasSelection) {
  const selectedShape = editor.getShape(selection.shapeId as TLShapeId)
  if (!selectedShape) return undefined

  if (isCanvasAnnotationShape(selectedShape)) {
    return getGeneratedImageTargetForAnnotation(
      editor,
      selectedShape.id as TLShapeId
    )?.imageId
  }

  if (isImageHolderShape(selectedShape)) {
    return (
      getLatestImageShapeIdFromHolder(editor, selectedShape.id as TLShapeId) ??
      selectedShape.id
    )
  }

  return selectedShape.id
}

function getAgentSelectionContextKey(editor: Editor) {
  return getAgentSelections(editor)
    .map((selection) => {
      const nodeId = getAgentContextNodeId(editor, selection)
      if (!nodeId) return selection.shapeId
      const shape = editor.getShape(nodeId as TLShapeId)
      const bounds = shape ? editor.getShapePageBounds(shape.id) : null
      const media = shape && bounds
        ? getContextNodeMedia(editor, shape, toBounds(bounds))
        : undefined
      return `${selection.shapeId}:${nodeId}:${media?.src ?? ""}`
    })
    .join("|")
}

export function exportAgentCanvasContextSnapshot(
  editor: Editor,
  options: ExportAgentCanvasContextOptions = {}
): CanvasContextSnapshot {
  const fallbackSelection =
    options.selection === undefined ? getSelection(editor) : options.selection
  const selections = options.selections ?? (fallbackSelection ? [fallbackSelection] : [])
  const selectedNodeIds = Array.from(
    new Set(
      selections.flatMap((selection) => {
        const nodeId = getAgentContextNodeId(editor, selection)
        return nodeId ? [nodeId] : []
      })
    )
  )
  const selectedNodeId = selectedNodeIds[0]

  const nodes = editor.getCurrentPageShapes().flatMap<CanvasContextInputNode>(
    (shape) => {
      const pageBounds = editor.getShapePageBounds(shape.id)
      if (!pageBounds) return []

      const bounds = toBounds(pageBounds)
      const meta = shapeMeta(shape)
      const isAnnotation = isCanvasAnnotationShape(shape)
      const annotationTarget = isAnnotation
        ? getGeneratedImageTargetForAnnotation(editor, shape.id as TLShapeId)
        : null
      const parentId = String(shape.parentId)

      return [
        {
          id: shape.id,
          kind: getContextNodeKind(shape),
          bounds,
          text: isAnnotation
            ? getAnnotationText(editor, shape.id as TLShapeId)
            : undefined,
          versionId:
            shape.type === "image"
              ? getCanvasImageVersionId(shape)
              : getStringMetaValue(meta, "versionId"),
          sourceNodeId:
            annotationTarget?.imageId ??
            getStringMetaValue(meta, "sourceShapeId"),
          parentNodeId: parentId.startsWith("shape:") ? parentId : undefined,
          media: getContextNodeMedia(editor, shape, bounds),
          referenceIds: getContextReferenceIds(meta),
        },
      ]
    }
  )

  return buildCanvasContextSnapshot(
    {
      scope: options.scope ?? "selection",
      selectedNodeId,
      selectedNodeIds,
      nodes,
    },
    {
      snapshotId: options.snapshotId,
      createdAt: options.createdAt,
    }
  )
}

type CanvasNodeReferenceResult = {
  references: ReferenceImage[]
  /** Connected upstream nodes that hold no media yet. Warns; never blocks. */
  pendingCount: number
}

const EMPTY_REFERENCE_RESULT: CanvasNodeReferenceResult = { references: [], pendingCount: 0 }

function toReferenceResult(transfer: CanvasMediaTransfer): CanvasNodeReferenceResult {
  return {
    references: transfer.references.map((reference) => ({
      id: `data-reference-${reference.sourceNodeId}`,
      name: reference.name,
      src: reference.src,
      mediaType: reference.mediaType,
    })),
    pendingCount: transfer.pendingSourceNodeIds.length,
  }
}

async function getVideoNodeReferenceImages(
  editor: Editor,
  videoShapeId: TLShapeId
): Promise<CanvasNodeReferenceResult> {
  const videoShape = editor.getShape(videoShapeId)
  if (!videoShape) return EMPTY_REFERENCE_RESULT
  const meta = shapeMeta(videoShape)
  const dataInputs = parseCanvasDataInputs(meta).filter(
    (edge) => edge.targetPortId === "references"
  )
  const legacySourceShapeId = getStringMetaValue(meta, "sourceShapeId")
  const sourceNodeIds = Array.from(
    new Set(
      dataInputs.length > 0
        ? dataInputs.map((edge) => edge.sourceNodeId)
        : legacySourceShapeId
          ? [legacySourceShapeId]
          : []
    )
  )

  const transferInputs = await Promise.all(
    sourceNodeIds.map(async (sourceNodeId): Promise<CanvasMediaTransferInput> => {
      const canonicalId = getCanvasDataNodeId(editor, sourceNodeId)
      const sourceShape = canonicalId ? editor.getShape(canonicalId) : null
      if (!sourceShape) return { sourceNodeId, state: "missing", mediaType: "image" }
      const sourceMeta = shapeMeta(sourceShape)
      const kind = getCanvasDataNodeKind(sourceShape)
      const mediaType: CanvasMediaKind = kind === "video" ? "video" : "image"
      // A legacy sourceShapeId link records no revision, so it cannot go stale.
      const edge = dataInputs.find((candidate) => candidate.sourceNodeId === sourceNodeId)
      const state: CanvasDataState =
        !edge || getCanvasDataNodeRevision(sourceShape, kind) === edge.sourceRevision
          ? "fresh"
          : "stale"

      if (kind === "image") {
        const imageShapeId =
          sourceShape.type === "image"
            ? (sourceShape.id as TLShapeId)
            : getLatestImageShapeIdFromHolder(editor, sourceShape.id as TLShapeId)
        if (!imageShapeId) return { sourceNodeId, state, mediaType }
        const imageShape = editor.getShape(imageShapeId)
        const src = getImageShapeSource(editor, imageShapeId)
        if (!src || imageShape?.type !== "image") return { sourceNodeId, state, mediaType }
        const resolvedSrc = src.startsWith("asset:")
          ? (await editor.resolveAssetUrl(imageShape.props.assetId, {
              shouldResolveToOriginal: true,
            })) ?? src
          : src
        return { sourceNodeId, state, mediaType, src: resolvedSrc }
      }

      if (kind === "video") {
        const videoSourceShapeId =
          sourceShape.type === "video"
            ? (sourceShape.id as TLShapeId)
            : (getStringMetaValue(sourceMeta, "latestVideoShapeId") as TLShapeId | undefined)
        const src =
          (videoSourceShapeId ? getVideoShapeSource(editor, videoSourceShapeId) : null) ??
          getStringMetaValue(sourceMeta, "videoSrc")
        return { sourceNodeId, state, mediaType, ...(src ? { src } : {}) }
      }

      return { sourceNodeId, state, mediaType }
    })
  )

  return toReferenceResult(resolveCanvasMediaTransfer(transferInputs))
}

async function getImageNodeReferenceImages(
  editor: Editor,
  imageNodeShapeId: TLShapeId
): Promise<CanvasNodeReferenceResult> {
  const imageNodeShape = editor.getShape(imageNodeShapeId)
  if (!imageNodeShape) return EMPTY_REFERENCE_RESULT
  const imageSourceIds = parseCanvasDataInputs(shapeMeta(imageNodeShape))
    .filter((edge) => edge.targetPortId === "references" && edge.dataType === "image")
    .map((edge) => edge.sourceNodeId)

  const imageEdges = parseCanvasDataInputs(shapeMeta(imageNodeShape)).filter(
    (edge) => edge.targetPortId === "references" && edge.dataType === "image"
  )

  const transferInputs = await Promise.all(
    Array.from(new Set(imageSourceIds)).map(async (sourceNodeId): Promise<CanvasMediaTransferInput> => {
      const edge = imageEdges.find((candidate) => candidate.sourceNodeId === sourceNodeId)
      const canonicalId = getCanvasDataNodeId(editor, sourceNodeId)
      const sourceShape = canonicalId ? editor.getShape(canonicalId) : null
      if (!sourceShape || getCanvasDataNodeKind(sourceShape) !== "image") {
        return { sourceNodeId, state: "missing", mediaType: "image" }
      }
      const state: CanvasDataState =
        edge && getCanvasDataNodeRevision(sourceShape, "image") === edge.sourceRevision
          ? "fresh"
          : "stale"
      const imageShapeId =
        sourceShape.type === "image"
          ? (sourceShape.id as TLShapeId)
          : getLatestImageShapeIdFromHolder(editor, sourceShape.id as TLShapeId)
      if (!imageShapeId) return { sourceNodeId, state, mediaType: "image" }
      const imageShape = editor.getShape(imageShapeId)
      const src = getImageShapeSource(editor, imageShapeId)
      if (!src || imageShape?.type !== "image") {
        return { sourceNodeId, state, mediaType: "image" }
      }
      const resolvedSrc = src.startsWith("asset:")
        ? (await editor.resolveAssetUrl(imageShape.props.assetId, {
            shouldResolveToOriginal: true,
          })) ?? src
        : src
      return { sourceNodeId, state, mediaType: "image", src: resolvedSrc }
    })
  )

  return toReferenceResult(resolveCanvasMediaTransfer(transferInputs))
}

/**
 * Upstream text the composer should show as numbered chips.
 *
 * A linked node that has not produced anything yet is `pending` rather than
 * `fresh`: the link exists, but this generation will run without it, and the
 * chip has to say so before the user pays for the run.
 */
function getComposerTextSources(
  editor: Editor,
  targetShapeId: TLShapeId
): ComposerTextSource[] {
  return getCanvasDataTextInputs(editor, targetShapeId).map((input) => {
    const sourceShape = editor.getShape(input.sourceNodeId as TLShapeId)
    const excerpt = input.value?.trim() ?? ""
    return {
      id: input.sourceNodeId,
      kind: getCanvasDataNodeKind(sourceShape) === "script" ? "script" : "text",
      ...(excerpt ? { excerpt } : {}),
      state: input.state === "fresh" && !excerpt ? "pending" : input.state,
    }
  })
}

function getCanvasDataTextInputs(
  editor: Editor,
  targetShapeId: TLShapeId
): CanvasTextTransferInput[] {
  const targetNodeId = getCanvasDataNodeId(editor, targetShapeId)
  const targetShape = targetNodeId ? editor.getShape(targetNodeId) : null
  if (!targetShape) return []
  const targetMeta = shapeMeta(targetShape)
  const storyboardShotId = getStringMetaValue(targetMeta, "storyboardShotId")
  return parseCanvasDataInputs(shapeMeta(targetShape)).flatMap<CanvasTextTransferInput>((edge) => {
    if (edge.dataType !== "text") return []
    const sourceNodeId = getCanvasDataNodeId(editor, edge.sourceNodeId)
    const sourceShape = sourceNodeId ? editor.getShape(sourceNodeId) : null
    if (!sourceShape) {
      return [{ sourceNodeId: edge.sourceNodeId, state: "missing" }] satisfies CanvasTextTransferInput[]
    }
    const sourceMeta = shapeMeta(sourceShape)
    const sourceKind = getCanvasDataNodeKind(sourceShape)
    const state = getCanvasDataNodeRevision(sourceShape, sourceKind) === edge.sourceRevision
      ? "fresh"
      : "stale"
    if (storyboardShotId && isScriptNodeShape(sourceShape)) {
      const shot = parseStoryboardShots(sourceMeta.storyboardShots).find(
        (candidate) => candidate.id === storyboardShotId
      )
      if (shot) {
        return [{
          sourceNodeId: sourceShape.id,
          state,
          value: buildStoryboardShotPrompt(shot),
        }] satisfies CanvasTextTransferInput[]
      }
    }
    const content =
      getStringMetaValue(sourceMeta, "content") ??
      getStringMetaValue(sourceMeta, "agentPromptContent")
    return [{
      sourceNodeId: sourceShape.id,
      state,
      ...(content ? { value: content } : {}),
    }] satisfies CanvasTextTransferInput[]
  })
}

export type AiCanvasProps = {
  readonly projectId: string
  readonly persistenceKey: string
}

export function AiCanvas({ projectId, persistenceKey }: AiCanvasProps) {
  useEffect(() => installBrowserZoomGuard(), [])
  const backupApi = useMemo(
    () => createCanvasBackupApiClient({ projectId }),
    [projectId]
  )

  const editorRef = useRef<Editor | null>(null)
  const unlistenRef = useRef<(() => void) | null>(null)
  const viewportSyncFrameRef = useRef<number | null>(null)
  const workspaceSaveTimerRef = useRef<number | null>(null)
  const mirrorSaveTimerRef = useRef<number | null>(null)
  const mirrorQueueRef = useRef<Promise<void>>(Promise.resolve())
  const bootStateRef = useRef<CanvasBootState>("hydrating")
  const readyEpochRef = useRef(0)
  const mountGenerationRef = useRef(0)
  const canvasActivatedRef = useRef(false)
  const autoServerRecoveryRevisionRef = useRef("")
  const canvasFileHandlerRegisteredRef = useRef(false)
  const versionsRef = useRef<ImageVersion[]>([])
  const untouchedCaptureRef = useRef<CapturedBrowserCanvas | null>(null)
  const serverRevisionRef = useRef<string | null>(null)
  const nextPublishAcknowledgementRef = useRef<
    "browser-new" | "browser-wins" | "restore" | undefined
  >(undefined)
  const lastSelectionKeyRef = useRef("")
  const directCanvasNodePointerRef = useRef<TLShapeId | null>(null)
  const canvasDataRevisionRef = useRef(new Map<string, string>())
  const slicingSessionRef = useRef<CanvasSlicingSession | null>(null)
  const [selection, setSelection] = useState<CanvasSelection | null>(null)
  const [annotationAction, setAnnotationAction] = useState<{
    annotationId: TLShapeId
    imageId: TLShapeId
    versionId: string
    x: number
    y: number
  } | null>(null)
  const [multiAnnotationAction, setMultiAnnotationAction] = useState<{
    imageId: TLShapeId
    versionId: string
    annotations: ResolvedAnnotation[]
    x: number
    y: number
  } | null>(null)
  const [sizeBar, setSizeBar] = useState<{
    x: number
    y: number
    presetId: CanvasSizePresetId
  } | null>(null)
  const [generationPanelPosition, setGenerationPanelPosition] = useState<FloatingPanelPosition | null>(null)
  const [nodeConnectorMenu, setNodeConnectorMenu] = useState<NodeConnectorMenu | null>(null)
  const nodeConnectorMenuRef = useRef<HTMLDivElement | null>(null)
  const nodeConnectorReturnFocusRef = useRef<HTMLElement | null>(null)
  const [nodeConnectorDrag, setNodeConnectorDrag] = useState<NodeConnectorDrag | null>(null)
  const nodeConnectorDragRef = useRef<NodeConnectorDrag | null>(null)
  const nodeConnectorMoveRef = useRef<(clientX: number, clientY: number) => void>(() => undefined)
  const nodeConnectorEndRef = useRef<(clientX: number, clientY: number) => void>(() => undefined)
  const nodeConnectorPointerCleanupRef = useRef<(() => void) | null>(null)
  const [dataNodeLinks, setDataNodeLinks] = useState<CanvasNodeLink[]>([])
  const [versionNodeLinks, setVersionNodeLinks] = useState<CanvasNodeLink[]>([])
  const [selectedDataNodeHasUsableText, setSelectedDataNodeHasUsableText] = useState(false)
  const [selectedTextSources, setSelectedTextSources] = useState<ComposerTextSource[]>([])
  const [selectedTextContent, setSelectedTextContent] = useState("")
  const [textPrompt, setTextPrompt] = useState("")
  const [textModel, setTextModel] = useState("")
  const [textStatus, setTextStatus] = useState<TextNodeComposerStatus>("idle")
  const [textStatusDetail, setTextStatusDetail] = useState("")
  const [selectedDataNodeState, setSelectedDataNodeState] = useState<CanvasDataState>("fresh")
  const [pendingReferenceCount, setPendingReferenceCount] = useState(0)
  const [canvasDataNodes, setCanvasDataNodes] = useState<CanvasDataNodeOverlay[]>([])
  // The node action bar clamps itself into this, so it has to follow the agent
  // rail opening and closing, not just window resizes.
  const [canvasViewportSize, setCanvasViewportSize] = useState(() => getCanvasAppViewportSize())
  const [nodeInputMenu, setNodeInputMenu] = useState<{
    x: number
    y: number
    targetShapeId: TLShapeId
    inputs: CanvasDataInputSummary[]
  } | null>(null)
  const [nativeTextConversionAction, setNativeTextConversionAction] = useState<{
    shapeId: TLShapeId
    x: number
    y: number
  } | null>(null)
  const [holderSize, setHolderSize] = useState<CanvasSize>(DEFAULT_HOLDER_SIZE)
  const [floatingSize, setFloatingSize] = useState<CanvasSize>(DEFAULT_HOLDER_SIZE)
  const [selectedShapeIds, setSelectedShapeIds] = useState<string[]>([])
  const [bulkExportCandidates, setBulkExportCandidates] = useState<BulkExportCandidate[]>([])
  const [bulkExportState, setBulkExportState] = useState<BulkExportBarState>("idle")
  const [bulkExportProgress, setBulkExportProgress] = useState<{ done: number; total: number } | null>(null)
  const [bulkExportOutcome, setBulkExportOutcome] = useState<string | null>(null)
  const bulkExportAbortRef = useRef<AbortController | null>(null)
  const [agentSelectionContextKey, setAgentSelectionContextKey] = useState("")
  const [selectedAnnotationIds, setSelectedAnnotationIds] = useState<string[]>([])
  const [selectedHolderHasImage, setSelectedHolderHasImage] = useState(false)
  const [slicingSession, setSlicingSession] = useState<CanvasSlicingSession | null>(null)
  const [slicingViewportBounds, setSlicingViewportBounds] = useState<Bounds | null>(null)
  const [sliceResultCount, setSliceResultCount] = useState(0)
  const [sliceDownloadSourceId, setSliceDownloadSourceId] = useState<TLShapeId | null>(null)
  const [isCodexTaskOpen, setIsCodexTaskOpen] = useState(false)
  const [codexTaskStatus, setCodexTaskStatus] = useState<"idle" | "generating">("idle")
  const [isCanvasAgentOpen, setIsCanvasAgentOpen] = useState(false)
  const [addNodeMenu, setAddNodeMenu] = useState<{
    x: number
    y: number
    pagePoint: { x: number; y: number }
  } | null>(null)
  const addNodeUploadInputRef = useRef<HTMLInputElement | null>(null)
  const addNodeUploadPointRef = useRef<{ x: number; y: number } | null>(null)
  const [storyboardRequestKey, setStoryboardRequestKey] = useState(0)
  const [isCanvasAgentBusy, setIsCanvasAgentBusy] = useState(false)
  const [foregroundAgentTask, setForegroundAgentTask] = useState<AgentTask>()
  const [codexTaskId, setCodexTaskId] = useState("")
  const [prompt, setPrompt] = useState("")
  const [videoPrompt, setVideoPrompt] = useState("")
  const [imageModel, setImageModel] = useState(() => readApiConfigFromSession().model)
  const [imageGenerationSettings, setImageGenerationSettings] = useState<ImageGenerationSettings>(
    () => readPreferences().imageDefaults
  )
  const [videoModel, setVideoModel] = useState(() => readApiConfigFromSession().videoModel)
  const [runtimeApiConfig, setRuntimeApiConfig] = useState(() => readApiConfigFromSession())
  const [modelCatalog, setModelCatalog] = useState(() => readModelCatalogFromSession())
  const [videoDurationSeconds, setVideoDurationSeconds] = useState(4)
  const [videoResolution, setVideoResolution] = useState<VideoResolution>("720p")
  const [referenceImages, setReferenceImages] = useState<ReferenceImage[]>([])
  const [imageNodeReferenceImages, setImageNodeReferenceImages] = useState<ReferenceImage[]>([])
  const [videoReferenceImages, setVideoReferenceImages] = useState<ReferenceImage[]>([])
  const [videoUploadedReferences, setVideoUploadedReferences] = useState<ReferenceImage[]>([])
  const [status, setStatus] = useState<GenerationStatus>("idle")
  const [statusDetail, setStatusDetail] = useState("")
  const [toastMessage, setToastMessage] = useState("")

  useEffect(() => {
    const update = () => setCanvasViewportSize(getCanvasAppViewportSize())
    update()

    const shell = document.querySelector<HTMLElement>(".canvas-app-shell")
    const observer = shell && typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(update)
      : null
    observer?.observe(shell as HTMLElement)
    window.addEventListener("resize", update)

    return () => {
      observer?.disconnect()
      window.removeEventListener("resize", update)
    }
  }, [])

  const runMediaNodeAction = useCallback(async (actionId: MediaNodeActionId, nodeId: TLShapeId) => {
    // Every other action is a placeholder today; the bar disables them, and
    // this keeps a future enabled one from silently doing nothing.
    if (actionId !== "download") return
    const editor = editorRef.current
    if (!editor) return

    try {
      const kind = await downloadGeneratedNodeMedia(editor, nodeId)
      setToastMessage(kind === "video" ? "原视频已开始下载" : "原图已开始下载")
    } catch (error) {
      setToastMessage(errorMessage(error, "下载失败"))
    }
  }, [])

  const [versions, setVersions] = useState<ImageVersion[]>([])
  const [bootState, setBootState] = useState<CanvasBootState>("hydrating")
  const [recoveryComparison, setRecoveryComparison] =
    useState<RecoveryComparison | null>(null)
  const [pendingRestore, setPendingRestore] = useState<RestoreJournal | null>(null)
  const [recoveryBusyAction, setRecoveryBusyAction] = useState<
    "use-browser" | "use-server" | "continue" | "rollback" | null
  >(null)
  const [recoveryError, setRecoveryError] = useState("")
  const [backupOpen, setBackupOpen] = useState(false)
  const [canvasRevision, setCanvasRevision] = useState<string | null>(null)
  const [backupStatusError, setBackupStatusError] = useState("")
  const [workspacePersistenceError, setWorkspacePersistenceError] = useState("")
  const [generationOverlay, setGenerationOverlay] = useState<{
    shapeId: TLShapeId
    bounds: Bounds
    label: string
    state: OrbState
    effect: "orb" | "scan-light"
    owner: "direct" | "agent"
  } | null>(null)
  const codexPollingTaskRef = useRef("")
  const codexResultContextRef = useRef<ResolvedCodexCanvasContext | null>(null)
  const videoPollingTaskRef = useRef("")

  const getAgentCanvasContext = useCallback(() => {
    if (bootStateRef.current !== "ready") {
      throw new CanvasRecoveryPendingError()
    }
    const editor = editorRef.current
    if (!editor) throw new Error("画布尚未准备完成")
    const selections = getAgentSelections(editor)
    const snapshot = exportAgentCanvasContextSnapshot(editor, { selections })
    const viewportBounds = toBounds(editor.getViewportPageBounds())
    const occupiedBounds = editor.getCurrentPageShapes().flatMap((shape) => {
      const parentId = String(shape.parentId)
      if (parentId.startsWith("shape:")) return []
      if (
        shape.type !== "frame" &&
        shape.type !== "image" &&
        shape.type !== "video"
      ) {
        return []
      }
      const pageBounds = editor.getShapePageBounds(shape.id)
      if (!pageBounds) return []
      return [
        {
          ...toBounds(pageBounds),
          taskId: getStringMetaValue(shapeMeta(shape), "agentTaskId"),
        },
      ]
    })
    const selectedNodeIds = snapshot.selectedNodeIds ?? []
    const selectionByNodeId = new Map<string, CanvasSelection>()
    for (const selection of selections) {
      const nodeId = getAgentContextNodeId(editor, selection)
      if (nodeId && !selectionByNodeId.has(nodeId)) {
        selectionByNodeId.set(nodeId, selection)
      }
    }
    let imageReferenceIndex = 0
    let videoReferenceIndex = 0
    const selectionPreviews = selectedNodeIds.flatMap((nodeId) => {
      const sourceShape = editor.getShape(nodeId as TLShapeId)
      const sourceBounds = sourceShape
        ? editor.getShapePageBounds(sourceShape.id)
        : null
      if (!sourceShape || !sourceBounds) return []
      const sourceMedia = getContextNodeMedia(
        editor,
        sourceShape,
        toBounds(sourceBounds)
      )
      const isVideo =
        sourceMedia?.mediaType === "video" || isVideoNodeShape(sourceShape)
      const canvasIndex = isVideo
        ? ++videoReferenceIndex
        : ++imageReferenceIndex

      return [{
        selectionId: selectionByNodeId.get(nodeId)?.shapeId ?? nodeId,
        nodeId,
        label: `${isVideo ? VIDEO_CANVAS_NAME : IMAGE_CANVAS_NAME}${Math.max(1, canvasIndex)}`,
        mediaType: sourceMedia?.mediaType,
        src: sourceMedia?.src,
      }]
    })

    return {
      snapshot,
      sourceBounds: snapshot.sourceNode?.bounds,
      viewportBounds,
      occupiedBounds,
      selectionPreviews,
    }
  }, [])

  const transitionBootState = useCallback((state: CanvasBootState) => {
    readyEpochRef.current += 1
    if (state !== "ready") {
      unlistenRef.current?.()
      unlistenRef.current = null
      canvasActivatedRef.current = false
      if (workspaceSaveTimerRef.current !== null) {
        window.clearTimeout(workspaceSaveTimerRef.current)
        workspaceSaveTimerRef.current = null
      }
      if (mirrorSaveTimerRef.current !== null) {
        window.clearTimeout(mirrorSaveTimerRef.current)
        mirrorSaveTimerRef.current = null
      }
    }
    bootStateRef.current = state
    setBootState(state)
    editorRef.current?.updateInstanceState({ isReadonly: state !== "ready" })
    canvasCommandBridge.setRecoveryAvailability(
      state === "ready" ? "ready" : "pending"
    )
  }, [])

  useEffect(() => {
    return () => {
      mountGenerationRef.current += 1
      readyEpochRef.current += 1
      editorRef.current = null
      unlistenRef.current?.()
      if (viewportSyncFrameRef.current !== null) {
        window.cancelAnimationFrame(viewportSyncFrameRef.current)
      }
      if (workspaceSaveTimerRef.current !== null) {
        window.clearTimeout(workspaceSaveTimerRef.current)
      }
      if (mirrorSaveTimerRef.current !== null) {
        window.clearTimeout(mirrorSaveTimerRef.current)
      }
      canvasCommandBridge.setRecoveryAvailability("pending")
    }
  }, [])

  useEffect(() => {
    versionsRef.current = versions
  }, [versions])

  useEffect(() => {
    slicingSessionRef.current = slicingSession
  }, [slicingSession])

  useEffect(() => {
    if (!toastMessage) return
    const timeout = window.setTimeout(() => setToastMessage(""), 5200)
    return () => window.clearTimeout(timeout)
  }, [toastMessage])

  useEffect(() => {
    const handleStoryboardExpanded = (event: Event) => {
      const detail = (event as CustomEvent<{ total?: number; created?: number }>).detail
      const total = detail?.total ?? 0
      const created = detail?.created ?? 0
      setToastMessage(
        created > 0
          ? `已展开 ${created} 个新图片节点，共同步 ${total} 个分镜`
          : `已同步 ${total} 个分镜图片节点`
      )
      const editor = editorRef.current
      if (editor) setDataNodeLinks(getCanvasDataNodeLinks(editor))
    }
    const handleStoryboardVideoExpanded = (event: Event) => {
      const detail = (event as CustomEvent<{
        total?: number
        created?: number
        skipped?: number
        adjusted?: number
      }>).detail
      const total = detail?.total ?? 0
      const created = detail?.created ?? 0
      const skipped = detail?.skipped ?? 0
      const adjusted = detail?.adjusted ?? 0
      const notes = [
        created > 0 ? `已生成 ${created} 个新视频节点` : `已同步 ${total} 个视频节点`,
        skipped > 0 ? `${skipped} 个分镜图片尚未生成，已跳过` : "",
        adjusted > 0 ? `${adjusted} 个镜头时长已调整到 4-15 秒` : "",
      ].filter(Boolean)
      setToastMessage(notes.join("；"))
      const editor = editorRef.current
      if (editor) setDataNodeLinks(getCanvasDataNodeLinks(editor))
    }
    const handleScriptSourcePulled = (event: Event) => {
      const reason = (event as CustomEvent<{ reason?: string }>).detail?.reason
      setToastMessage(
        reason === "unchanged"
          ? "脚本已与上游一致"
          : reason === "empty"
            ? "上游暂无可取用的文本"
            : "已取用上游文本，可继续拆成分镜"
      )
    }
    window.addEventListener(STORYBOARD_EXPANDED_EVENT, handleStoryboardExpanded)
    window.addEventListener(STORYBOARD_VIDEO_EXPANDED_EVENT, handleStoryboardVideoExpanded)
    window.addEventListener(SCRIPT_SOURCE_PULLED_EVENT, handleScriptSourcePulled)
    return () => {
      window.removeEventListener(STORYBOARD_EXPANDED_EVENT, handleStoryboardExpanded)
      window.removeEventListener(STORYBOARD_VIDEO_EXPANDED_EVENT, handleStoryboardVideoExpanded)
      window.removeEventListener(SCRIPT_SOURCE_PULLED_EVENT, handleScriptSourcePulled)
    }
  }, [])

  useEffect(() => {
    const closeSizeBar = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest("[data-canvas-size-bar]")) return
      const editor = editorRef.current
      if (editor) {
        const holderId = getHolderAtPagePoint(
          editor,
          getPagePointFromViewportPoint(editor, { x: event.clientX, y: event.clientY })
        )
        if (holderId) return
      }
      setSizeBar(null)
    }

    window.addEventListener("pointerdown", closeSizeBar, { capture: true })
    return () => window.removeEventListener("pointerdown", closeSizeBar, { capture: true })
  }, [])

  useEffect(() => {
    if (!nodeInputMenu) return
    const closeNodeInputMenu = (event: PointerEvent) => {
      const target = event.target
      if (
        target instanceof Element &&
        (target.closest(".canvas-data-input-menu") || target.closest(".canvas-data-port--input"))
      ) {
        return
      }
      setNodeInputMenu(null)
    }
    document.addEventListener("pointerdown", closeNodeInputMenu, { capture: true })
    return () => document.removeEventListener("pointerdown", closeNodeInputMenu, { capture: true })
  }, [nodeInputMenu])

  useEffect(() => {
    window.localStorage.removeItem(IMAGE_VERSION_STORAGE_KEY)
  }, [])

  useEffect(() => {
    const syncModelConfiguration = () => {
      setRuntimeApiConfig(readApiConfigFromSession())
      setModelCatalog(readModelCatalogFromSession())
    }
    syncModelConfiguration()
    window.addEventListener(API_CONFIG_CHANGED_EVENT, syncModelConfiguration)
    window.addEventListener(MODEL_CATALOG_CHANGED_EVENT, syncModelConfiguration)
    return () => {
      window.removeEventListener(API_CONFIG_CHANGED_EVENT, syncModelConfiguration)
      window.removeEventListener(MODEL_CATALOG_CHANGED_EVENT, syncModelConfiguration)
    }
  }, [])

  const syncSelection = useCallback((editor: Editor) => {
    const nextSelection = getSelection(editor)
    const nextSelectedShapeIds = editor.getSelectedShapeIds()

    setDataNodeLinks(getCanvasDataNodeLinks(editor))
    setCanvasDataNodes(getCanvasDataNodeOverlays(editor))
    setVersionNodeLinks(getVersionNodeLinks(editor))
    setSelectedShapeIds(nextSelectedShapeIds)
    setBulkExportCandidates(getBulkExportCandidates(editor))
    setAgentSelectionContextKey(getAgentSelectionContextKey(editor))
    setSelectedAnnotationIds(
      nextSelectedShapeIds.filter((id) => {
        const shape = editor.getShape(id)
        return isCanvasAnnotationShape(shape)
      })
    )
    setSelection(nextSelection)
    const nextSelectedDataNodeId = getCanvasDataNodeIdForShape(
      editor,
      editor.getOnlySelectedShape()
    )
    setSelectedDataNodeHasUsableText(Boolean(
      nextSelectedDataNodeId && hasUsableCanvasTextPrompt(
        getCanvasDataTextInputs(editor, nextSelectedDataNodeId).flatMap((input) =>
          input.value ? [input.value] : []
        )
      )
    ))
    setSelectedTextSources(
      nextSelectedDataNodeId ? getComposerTextSources(editor, nextSelectedDataNodeId) : []
    )
    const selectedTextShape = nextSelection?.kind === "text"
      ? editor.getShape(nextSelection.shapeId as TLShapeId)
      : null
    setSelectedTextContent(
      selectedTextShape
        ? getStringMetaValue(shapeMeta(selectedTextShape), "content") ?? ""
        : ""
    )
    setSelectedDataNodeState(
      nextSelectedDataNodeId
        ? getEffectiveCanvasDataNodeState(editor, nextSelectedDataNodeId)
        : "fresh"
    )
    setNodeInputMenu((current) =>
      current && current.targetShapeId === nextSelectedDataNodeId
        ? {
            ...current,
            inputs: getCanvasDataInputSummaries(editor, current.targetShapeId),
          }
        : null
    )
    setSelectedHolderHasImage(
      nextSelection?.kind === "holder" &&
        Boolean(getLatestImageShapeIdFromHolder(editor, nextSelection.shapeId as TLShapeId))
    )
    const slicingTarget = getSlicingTarget(editor)
    setSliceResultCount(
      slicingTarget
        ? getSliceResultHolders(editor, slicingTarget.sourceHolderId).length
        : 0
    )

    // Reset once here so every selection branch starts clean; the async
    // reference resolvers below set the real count for the new selection.
    setPendingReferenceCount(0)

    // Clear whatever this selection cannot show, derived from one table rather
    // than hand-listed per branch. Branches below only set what they own.
    const panels = resolveSelectionPanels(nextSelection?.kind ?? null)
    if (!panels.imageReferences) setImageNodeReferenceImages([])
    if (!panels.videoReferences) setVideoReferenceImages([])
    if (!panels.sizeBar) setSizeBar(null)
    if (!panels.generationPanel) setGenerationPanelPosition(null)
    if (!panels.connectorMenu) setNodeConnectorMenu(null)

    if (nextSelection?.kind === "holder") {
      const selectedImageNodeId = nextSelection.shapeId
      const bounds = editor.getShapePageBounds(nextSelection.shapeId as TLShapeId)
      if (bounds) {
        const normalizedSize = normalizeCanvasSize({ width: bounds.w, height: bounds.h })
        const shape = editor.getShape(nextSelection.shapeId as TLShapeId)
        const meta = shapeMeta(shape)
        setPrompt(getStringMetaValue(meta, "prompt") ?? "")
        setImageModel(resolveNodeModelId(meta, readApiConfigFromSession().model))
        setImageGenerationSettings(normalizeImageGenerationSettings(meta.imageGenerationSettings))
        const viewportBounds = getViewportShapeBounds(editor, nextSelection.shapeId as TLShapeId)
        setHolderSize(normalizedSize)
        setFloatingSize(normalizedSize)
        if (viewportBounds) {
          setSizeBar({
            ...getCanvasSizeBarPosition(viewportBounds, getCanvasAppViewportSize()),
            presetId: isCanvasSizePresetId(meta.sizePreset) ? meta.sizePreset : "custom",
          })
        }
        setGenerationPanelPosition(viewportBounds ? getFloatingPanelPosition(viewportBounds) : null)
        if (viewportBounds) {
          window.requestAnimationFrame(() =>
            revealDockedGenerationPanel(editor, nextSelection.shapeId as TLShapeId, viewportBounds)
          )
        }
      }
      void getImageNodeReferenceImages(editor, selectedImageNodeId as TLShapeId).then((result) => {
        const currentSelection = getSelection(editor)
        if (
          currentSelection?.kind === "holder" &&
          currentSelection.shapeId === selectedImageNodeId
        ) {
          setImageNodeReferenceImages(result.references)
          setPendingReferenceCount(result.pendingCount)
        }
      })
    } else if (nextSelection?.kind === "video") {
      const bounds = editor.getShapePageBounds(nextSelection.shapeId as TLShapeId)
      const viewportBounds = getViewportShapeBounds(editor, nextSelection.shapeId as TLShapeId)
      if (bounds) {
        const normalizedSize = normalizeCanvasSize({ width: bounds.w, height: bounds.h })
        const shape = editor.getShape(nextSelection.shapeId as TLShapeId)
        const meta = shapeMeta(shape)
        setVideoPrompt(getStringMetaValue(meta, "prompt") ?? "")
        setVideoModel(resolveNodeModelId(meta, readApiConfigFromSession().videoModel))
        setFloatingSize(normalizedSize)
        if (viewportBounds) {
          setSizeBar({
            ...getCanvasSizeBarPosition(viewportBounds, getCanvasAppViewportSize()),
            presetId: isCanvasSizePresetId(meta.sizePreset) ? meta.sizePreset : "custom",
          })
        }
      }
      setGenerationPanelPosition(viewportBounds ? getFloatingPanelPosition(viewportBounds) : null)
      if (viewportBounds) {
        window.requestAnimationFrame(() =>
          revealDockedGenerationPanel(editor, nextSelection.shapeId as TLShapeId, viewportBounds)
        )
      }
      const selectedVideoShapeId = nextSelection.shapeId
      setVideoReferenceImages([])
      void getVideoNodeReferenceImages(editor, selectedVideoShapeId as TLShapeId).then((result) => {
        const currentSelection = getSelection(editor)
        if (currentSelection?.kind === "video" && currentSelection.shapeId === selectedVideoShapeId) {
          setVideoReferenceImages(result.references)
          setPendingReferenceCount(result.pendingCount)
        }
      })
    } else if (nextSelection?.kind === "text") {
      const shape = editor.getShape(nextSelection.shapeId as TLShapeId)
      const meta = shapeMeta(shape)
      setTextPrompt(getPendingTextComposerPrompt(meta))
      setTextModel(resolveNodeModelId(meta, readApiConfigFromSession().textModel))
      setTextStatus("idle")
      setTextStatusDetail("")
      const viewportBounds = getViewportShapeBounds(editor, nextSelection.shapeId as TLShapeId)
      setGenerationPanelPosition(viewportBounds ? getFloatingPanelPosition(viewportBounds) : null)
      if (viewportBounds) {
        window.requestAnimationFrame(() =>
          revealDockedGenerationPanel(editor, nextSelection.shapeId as TLShapeId, viewportBounds)
        )
      }
    }

    const selectedShape = editor.getOnlySelectedShape()
    const selectedMeta = shapeMeta(selectedShape)

    if (selectedShape?.type === "text") {
      const bounds = editor.getShapePageBounds(selectedShape.id)
      if (bounds) {
        const anchor = editor.pageToViewport({
          x: bounds.x + bounds.w,
          y: bounds.y,
        })
        setNativeTextConversionAction({
          shapeId: selectedShape.id as TLShapeId,
          x: anchor.x + 10,
          y: Math.max(16, anchor.y - 4),
        })
      } else {
        setNativeTextConversionAction(null)
      }
    } else {
      setNativeTextConversionAction(null)
    }

    if (
      selectedShape &&
      isCanvasAnnotationShape(selectedShape) &&
      selectedMeta.kind !== "image-holder" &&
      selectedMeta.kind !== "version-link"
    ) {
      const target = getGeneratedImageTargetForAnnotation(editor, selectedShape.id as TLShapeId)
      if (target) {
        const anchor = editor.pageToViewport({
          x: target.annotationBounds.x + target.annotationBounds.w,
          y: target.annotationBounds.y,
        })
        setAnnotationAction({
          annotationId: selectedShape.id as TLShapeId,
          imageId: target.imageId,
          versionId: target.versionId,
          x: anchor.x + 8,
          y: anchor.y - 4,
        })
        setMultiAnnotationAction(null)
        return
      }
    }

    setAnnotationAction(null)

    if (
      selectedShape?.type === "image" &&
      (selectedMeta.kind === "generated-image" || selectedMeta.asuiNode === "generated-image") &&
      typeof selectedMeta.versionId === "string"
    ) {
      const annotations = getImageAnnotationsForGeneration(editor, selectedShape.id as TLShapeId)
      const imageBounds = editor.getShapePageBounds(selectedShape.id)
      if (annotations.length >= 2 && imageBounds) {
        const anchor = editor.pageToViewport({ x: imageBounds.x + imageBounds.w, y: imageBounds.y })
        setMultiAnnotationAction({
          imageId: selectedShape.id as TLShapeId,
          versionId: selectedMeta.versionId,
          annotations,
          x: anchor.x + 8,
          y: anchor.y + 36,
        })
        return
      }
    }

    if (nextSelectedShapeIds.length >= 2) {
      const annotations = nextSelectedShapeIds
        .map((id) => resolveAnnotationForGeneration(editor, id as TLShapeId))
        .filter((annotation): annotation is ResolvedAnnotation => {
          if (!annotation) return false
          return annotation.text.trim().length > 0
        })
      const target = validateSameAnnotationTarget(annotations)
      if (target && annotations.length >= 2) {
        const firstBounds = editor.getShapePageBounds(annotations[0].annotationId as TLShapeId)
        const anchor = firstBounds ? editor.pageToViewport({ x: firstBounds.x + firstBounds.w, y: firstBounds.y }) : { x: 120, y: 120 }
        setMultiAnnotationAction({
          imageId: target.imageId as TLShapeId,
          versionId: target.versionId,
          annotations,
          x: anchor.x + 8,
          y: anchor.y + 36,
        })
        return
      }
    }

    setMultiAnnotationAction(null)
  }, [])

  const syncViewportUi = useCallback((editor: Editor) => {
    document.querySelector<HTMLElement>(".canvas-app-shell")?.style.setProperty(
      "--canvas-composer-scale",
      String(generationPanelScaleForZoom(editor.getZoomLevel()))
    )
    const nextSelection = getSelection(editor)
    if (nextSelection && hasFloatingGenerationPanel(nextSelection.kind)) {
      const shapeId = nextSelection.shapeId as TLShapeId
      const viewportBounds = getViewportShapeBounds(editor, shapeId)
      const nextPanelPosition = viewportBounds ? getFloatingPanelPosition(viewportBounds) : null

      setGenerationPanelPosition((current) =>
        positionsMatch(current, nextPanelPosition) ? current : nextPanelPosition
      )

      if (
        viewportBounds &&
        (nextSelection.kind === "holder" || nextSelection.kind === "video")
      ) {
        setSizeBar((current) => {
          if (!current) return current

          const { x: nextX, y: nextY } = getCanvasSizeBarPosition(
            viewportBounds,
            getCanvasAppViewportSize()
          )
          if (Math.abs(current.x - nextX) < 0.25 && Math.abs(current.y - nextY) < 0.25) {
            return current
          }

          return {
            ...current,
            x: nextX,
            y: nextY,
          }
        })
      }

    } else if (nextSelection?.kind === "image") {
      setGenerationPanelPosition((current) => (current === null ? current : null))
    } else {
      setGenerationPanelPosition((current) => (current === null ? current : null))
    }

    setDataNodeLinks(getCanvasDataNodeLinks(editor))
    setCanvasDataNodes(getCanvasDataNodeOverlays(editor))
    setVersionNodeLinks(getVersionNodeLinks(editor))
    setGenerationOverlay((current) => {
      if (!current) return current
      const bounds = getViewportShapeBounds(editor, current.shapeId)
      if (!bounds) return null
      return boundsMatch(current.bounds, bounds) ? current : { ...current, bounds }
    })
    const activeSlicingSession = slicingSessionRef.current
    setSlicingViewportBounds((current) => {
      if (!activeSlicingSession) return current === null ? current : null
      const bounds = getViewportShapeBounds(editor, activeSlicingSession.sourceImageId)
      return boundsMatch(current, bounds) ? current : bounds
    })
  }, [])

  const scheduleViewportSync = useCallback(
    (editor: Editor) => {
      if (viewportSyncFrameRef.current !== null) return

      viewportSyncFrameRef.current = window.requestAnimationFrame(() => {
        viewportSyncFrameRef.current = null
        syncViewportUi(editor)
      })
    },
    [syncViewportUi]
  )

  useEffect(() => {
    const syncAfterWindowResize = () => {
      const editor = editorRef.current
      if (editor) scheduleViewportSync(editor)
    }

    window.addEventListener("resize", syncAfterWindowResize)
    const shell = document.querySelector<HTMLElement>(".canvas-app-shell")
    const observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(syncAfterWindowResize)
    if (shell) observer?.observe(shell)

    return () => {
      window.removeEventListener("resize", syncAfterWindowResize)
      observer?.disconnect()
    }
  }, [scheduleViewportSync])

  const showGenerationOverlay = useCallback((
    shapeId: TLShapeId,
    label: string,
    state: OrbState = "working",
    effect: "orb" | "scan-light" = "orb"
  ) => {
    const editor = editorRef.current
    if (!editor) return

    const bounds = getViewportShapeBounds(editor, shapeId)
    if (!bounds) return

    setGenerationOverlay({ shapeId, bounds, label, state, effect, owner: "direct" })
  }, [])

  /**
   * The in-flight image generation, so the user can stop it.
   *
   * A single ref rather than a set: the canvas runs one direct generation at a
   * time, and the overlay that offers the cancel belongs to that one run.
   */
  const generationAbortRef = useRef<AbortController | null>(null)

  /** Start a run, replacing any controller a previous run left behind. */
  const beginCancellableGeneration = useCallback(() => {
    generationAbortRef.current?.abort()
    const controller = new AbortController()
    generationAbortRef.current = controller
    return controller
  }, [])

  /** Drop the controller once a run settles, so a later cancel cannot fire. */
  const endCancellableGeneration = useCallback((controller: AbortController) => {
    if (generationAbortRef.current === controller) generationAbortRef.current = null
  }, [])

  const cancelGeneration = useCallback(() => {
    generationAbortRef.current?.abort()
    generationAbortRef.current = null
  }, [])

  const clearGenerationOverlay = useCallback(() => {
    setGenerationOverlay(null)
  }, [])

  useEffect(() => {
    const editor = editorRef.current
    const selectedCanvasId = foregroundAgentTask?.selectedCanvasId
    if (!editor || !selectedCanvasId) {
      setGenerationOverlay((current) =>
        current?.owner === "agent" ? null : current
      )
      return
    }

    const shapeId = selectedCanvasId as TLShapeId
    const bounds = getViewportShapeBounds(editor, shapeId)
    if (!bounds) {
      setGenerationOverlay((current) =>
        current?.owner === "agent" ? null : current
      )
      return
    }
    const mediaType = foregroundAgentTask.compiledPrompt?.outputs[0]?.mediaType
    const statusPresentation: Partial<
      Record<AgentTask["status"], { label: string; state: OrbState }>
    > = {
      queued: { label: "等待 Agent 执行", state: "listening" },
      understanding: { label: "Agent 正在理解需求", state: "listening" },
      "reading-skill": { label: "Agent 正在读取 Skill", state: "searching" },
      "reading-canvas": { label: "Agent 正在读取画布", state: "searching" },
      "compiling-prompt": { label: "Agent 正在整理提示词", state: "composing" },
      planning: { label: "Agent 正在规划步骤", state: "solving" },
      executing: {
        label: `Agent 正在生成${mediaType === "video" ? "视频" : "图片"}`,
        state: "working",
      },
      "writing-canvas": { label: "Agent 正在写回画布", state: "shaping" },
    }
    const presentation = statusPresentation[foregroundAgentTask.status]
    if (!presentation) return

    setGenerationOverlay((current) =>
      current?.owner === "direct"
        ? current
        : {
            shapeId,
            bounds,
            label: presentation.label,
            state: presentation.state,
            effect: "scan-light",
            owner: "agent",
          }
    )
  }, [foregroundAgentTask])

  const applyAgentCanvasCommands = useCallback(
    async (
      batch: AgentCanvasCommandBatch
    ): Promise<AgentCanvasCommandAcknowledgement> => {
      if (bootStateRef.current !== "ready") {
        throw new CanvasRecoveryPendingError()
      }
      const editor = editorRef.current
      if (!editor) {
        return {
          batchId: batch.id,
          taskId: batch.taskId,
          status: "rejected",
          resultNodeIds: [],
          artifactNodeIds: {},
          errors: [{ message: "画布尚未准备好" }],
        }
      }

      const createdNodes = new Map<
        string,
        {
          logicalId: TLShapeId
          connectionId: TLShapeId
          artifactId: string
        }
      >()
      const resultNodeIds: string[] = []
      const artifactNodeIds: Record<string, string> = {}
      const errors: AgentCanvasCommandAcknowledgement["errors"] = []
      const createdImageVersions: ImageVersion[] = []

      for (const [commandIndex, command] of batch.commands.entries()) {
        try {
          if (command.type === "create-prompt-node") {
            const existingPrompt = editor
              .getCurrentPageShapes()
              .find((shape) => {
                if (shape.type !== "frame" || !isAgentPromptShape(shape)) return false
                return matchesAgentPromptNode({
                  meta: shapeMeta(shape),
                  taskId: batch.taskId,
                  nodeRef: command.nodeRef,
                })
              })
            const promptNodeId =
              existingPrompt?.id ?? createShapeId()

            if (existingPrompt) {
              editor.updateShape({
                id: existingPrompt.id,
                type: "frame",
                x: command.bounds.x,
                y: command.bounds.y,
                props: {
                  w: command.bounds.w,
                  h: command.bounds.h,
                  name: command.title,
                },
                meta: {
                  ...existingPrompt.meta,
                  agentPromptNodeRef: command.nodeRef,
                  agentPromptContent: command.content,
                  agentPromptTitle: command.title,
                },
              })
            } else {
              editor.createShape({
                id: promptNodeId,
                type: "frame",
                x: command.bounds.x,
                y: command.bounds.y,
                props: {
                  w: command.bounds.w,
                  h: command.bounds.h,
                  name: command.title,
                  color: "grey",
                },
                meta: {
                  kind: "agent-prompt",
                  asuiNode: "agent-prompt",
                  asuiMetaVersion: ASUI_META_VERSION,
                  agentTaskId: batch.taskId,
                  agentPromptNodeRef: command.nodeRef,
                  agentPromptTitle: command.title,
                  agentPromptContent: command.content,
                },
              })
            }

            createdNodes.set(command.nodeRef, {
              logicalId: promptNodeId,
              connectionId: promptNodeId,
              artifactId: command.nodeRef,
            })
            resultNodeIds.push(promptNodeId)
            void persistCanvasTextToWorkspace(
              batch.taskId,
              command.title,
              command.content,
              projectId
            ).catch(() => undefined)
            continue
          }

          if (command.type === "create-image-node") {
            let version: ImageVersion = {
              versionId: command.artifact.versionId,
              parentVersionId: command.artifact.parentVersionId,
              prompt: command.artifact.prompt,
              src: command.artifact.src,
              width: command.artifact.width,
              height: command.artifact.height,
              createdAt: command.artifact.createdAt,
            }
            try {
              version = await persistImageVersion(version)
            } catch {
              // Keep the generated result usable when local asset persistence is unavailable.
            }
            const { holderId, imageId } = createImageHolderWithImage(
              editor,
              version,
              command.bounds
            )
            const holder = editor.getShape(holderId)
            const image = editor.getShape(imageId)

            // Holder and image get identical provenance; either one may be
            // the shape the user selects.
            const artifactMeta = {
              taskId: batch.taskId,
              artifactId: command.artifact.id,
            }
            if (holder) {
              editor.updateShape({
                id: holderId,
                type: holder.type,
                meta: agentArtifactMeta({ existingMeta: holder.meta, ...artifactMeta }),
              })
            }
            if (image) {
              editor.updateShape({
                id: imageId,
                type: image.type,
                meta: agentArtifactMeta({ existingMeta: image.meta, ...artifactMeta }),
              })
            }

            createdNodes.set(command.nodeRef, {
              logicalId: holderId,
              connectionId: imageId,
              artifactId: command.artifact.id,
            })
            resultNodeIds.push(holderId)
            artifactNodeIds[command.artifact.id] = holderId
            createdImageVersions.push(version)
            continue
          }

          if (command.type === "create-video-node") {
            const videoNodeId = createShapeId()
            editor.createShape({
              id: videoNodeId,
              type: "frame",
              x: command.bounds.x,
              y: command.bounds.y,
              props: {
                w: command.bounds.w,
                h: command.bounds.h,
                name: `AI Video Holder${
                  command.artifact.durationSeconds
                    ? ` · ${command.artifact.durationSeconds}s`
                    : ""
                }${
                  command.artifact.resolution
                    ? ` · ${command.artifact.resolution}`
                    : ""
                }`,
                color: "blue",
              },
              meta: {
                kind: "video-node",
                asuiNode: "video-node",
                asuiMetaVersion: ASUI_META_VERSION,
                status: "completed",
                agentTaskId: batch.taskId,
                agentArtifactId: command.artifact.id,
                prompt: command.prompt,
                resolvedPrompt: command.prompt,
              },
            })
            const videoShapeId = createVideoShape(editor, {
              src: command.artifact.src,
              prompt: command.prompt,
              bounds: {
                x: 0,
                y: 0,
                w: command.bounds.w,
                h: command.bounds.h,
              },
              parentId: videoNodeId,
              taskId: command.artifact.taskId ?? batch.taskId,
            })
            const videoNode = editor.getShape(videoNodeId)
            if (videoNode) {
              editor.updateShape({
                id: videoNodeId,
                type: videoNode.type,
                meta: {
                  ...videoNode.meta,
                  latestVideoShapeId: videoShapeId,
                },
              })
            }

            createdNodes.set(command.nodeRef, {
              logicalId: videoNodeId,
              connectionId: videoNodeId,
              artifactId: command.artifact.id,
            })
            resultNodeIds.push(videoNodeId)
            artifactNodeIds[command.artifact.id] = videoNodeId
            continue
          }

          if (command.type === "create-3d-preview-node") {
            const referenceShapeIds = command.referenceNodeRefs.map(
              (nodeRef) => {
                const referencedNode = createdNodes.get(nodeRef)
                const referencedShape = referencedNode
                  ? editor.getShape(referencedNode.logicalId)
                  : null
                if (
                  !referencedNode ||
                  !isImageHolderShape(referencedShape)
                ) {
                  throw new Error("3D 预览缺少有效的图片参考节点")
                }
                return referencedNode.logicalId
              }
            )
            const previewSpec = safe3dPreviewSpecSchema.parse({
              version: 1,
              mode: "multiview-proxy",
              title: command.title,
              referenceShapeIds,
            })
            const previewNodeId = createShapeId()
            editor.createShape({
              id: previewNodeId,
              type: "frame",
              x: command.bounds.x,
              y: command.bounds.y,
              props: {
                w: command.bounds.w,
                h: command.bounds.h,
                name: command.title,
                color: "grey",
              },
              meta: {
                kind: "3d-preview",
                asuiNode: "3d-preview",
                asuiMetaVersion: ASUI_META_VERSION,
                status: "completed",
                agentTaskId: batch.taskId,
                agent3dPreview: previewSpec,
              },
            })

            createdNodes.set(command.nodeRef, {
              logicalId: previewNodeId,
              connectionId: previewNodeId,
              artifactId: command.nodeRef,
            })
            resultNodeIds.push(previewNodeId)
            continue
          }

          if (command.type === "create-3d-model-node") {
            const previewNodeId = createShapeId()
            editor.createShape({
              id: previewNodeId,
              type: "frame",
              x: command.bounds.x,
              y: command.bounds.y,
              props: {
                w: command.bounds.w,
                h: command.bounds.h,
                name: command.artifact.spec.title,
                color: "grey",
              },
              meta: {
                kind: "3d-model",
                asuiNode: "3d-model",
                asuiMetaVersion: ASUI_META_VERSION,
                status: "completed",
                agentTaskId: batch.taskId,
                agentArtifactId: command.artifact.id,
                agent3dModel: command.artifact.spec,
              },
            })

            createdNodes.set(command.nodeRef, {
              logicalId: previewNodeId,
              connectionId: previewNodeId,
              artifactId: command.artifact.id,
            })
            resultNodeIds.push(previewNodeId)
            artifactNodeIds[command.artifact.id] = previewNodeId
            continue
          }

          if (command.type === "connect-nodes") {
            const target = createdNodes.get(command.targetNodeRef)
            const createdSource = command.sourceNodeRef
              ? createdNodes.get(command.sourceNodeRef)
              : undefined
            const sourceId =
              createdSource?.connectionId ?? command.sourceNodeId
            const source = sourceId
              ? editor.getShape(sourceId as TLShapeId)
              : null
            const connectionTarget = target
              ? editor.getShape(target.connectionId)
              : null
            if (!target || !source || !connectionTarget) {
              throw new Error("无法连接生成结果与来源画布")
            }
            editor.updateShape({
              id: target.connectionId,
              type: connectionTarget.type,
              meta: {
                ...connectionTarget.meta,
                sourceShapeId: source.id,
                agentTaskId: batch.taskId,
              },
            })
            continue
          }

          if (command.type === "set-recommended-result") {
            const target = createdNodes.get(command.nodeRef)
            const shape = target ? editor.getShape(target.logicalId) : null
            if (!target || !shape) {
              throw new Error("找不到需要推荐的生成结果")
            }
            editor.updateShape({
              id: target.logicalId,
              type: shape.type,
              meta: {
                ...shape.meta,
                recommendedResult: true,
              },
            })
            continue
          }

          const focusIds = command.nodeRefs
            .map((nodeRef) => createdNodes.get(nodeRef)?.logicalId)
            .filter((shapeId): shapeId is TLShapeId => Boolean(shapeId))
          if (focusIds.length === 0) {
            throw new Error("找不到需要聚焦的生成结果")
          }
          editor.select(...focusIds)
          const resultBounds = editor.getSelectionPageBounds()
          if (resultBounds) {
            focusCanvasBounds(editor, toBounds(resultBounds), 240)
          } else {
            editor.zoomToSelection({ animation: { duration: 240 } })
          }
        } catch (error) {
          errors.push({
            commandIndex,
            message: errorMessage(error, "画布命令执行失败"),
          })
        }
      }

      if (createdImageVersions.length > 0) {
        setVersions((current) => mergeAgentImageVersions(current, createdImageVersions))
      }
      setDataNodeLinks(getCanvasDataNodeLinks(editor))
      setVersionNodeLinks(getVersionNodeLinks(editor))

      const commandStatus = resolveAgentBatchStatus({
        resultCount: resultNodeIds.length,
        errorCount: errors.length,
      })

      return {
        batchId: batch.id,
        taskId: batch.taskId,
        status: commandStatus,
        resultNodeIds,
        artifactNodeIds,
        errors,
      }
    },
    [projectId]
  )

  useEffect(() => {
    if (bootState !== "ready") return
    return canvasCommandBridge.subscribe(applyAgentCanvasCommands)
  }, [applyAgentCanvasCommands, bootState])

  const scheduleWorkspaceSave = useCallback((editor: Editor, immediate = false) => {
    if (bootStateRef.current !== "ready") return
    if (workspaceSaveTimerRef.current !== null) {
      window.clearTimeout(workspaceSaveTimerRef.current)
    }
    workspaceSaveTimerRef.current = window.setTimeout(
      () => {
        workspaceSaveTimerRef.current = null
        if (bootStateRef.current !== "ready") return
        const epoch = readyEpochRef.current
        const isCurrent = () =>
          bootStateRef.current === "ready" &&
          readyEpochRef.current === epoch &&
          editorRef.current === editor
        void persistReadyCanvasWorkspace({
          capture: () => captureBrowserCanvas(editor, versionsRef.current),
          isCurrent,
          persist: (content) => persistCanvasDocumentToWorkspace(content, projectId),
          onError: () => {
            notifyCanvasWorkspacePersistenceError("save-failed")
          },
        })
      },
      immediate ? 0 : 700
    )
  }, [projectId])

  const publishCurrentMirror = useCallback(async (editor: Editor) => {
    if (bootStateRef.current !== "ready") return
    const epoch = readyEpochRef.current
    const isCurrent = () =>
      bootStateRef.current === "ready" &&
      readyEpochRef.current === epoch &&
      editorRef.current === editor
    await publishReadyCanvasMirror({
      api: backupApi,
      capture: () => captureBrowserCanvas(editor, versionsRef.current),
      isCurrent,
      getServerRevision: () => serverRevisionRef.current,
      getAcknowledgement: () => nextPublishAcknowledgementRef.current,
      onPublished: (state) => {
        nextPublishAcknowledgementRef.current = undefined
        serverRevisionRef.current = state.revision
        setCanvasRevision(state.revision)
        setBackupStatusError("")
      },
      onBackupError: (error) => {
        setBackupStatusError(errorMessage(error, "自动备份失败"))
      },
    })
  }, [backupApi])

  const scheduleCurrentMirrorSave = useCallback(
    (editor: Editor, immediate = false) => {
      if (bootStateRef.current !== "ready") return
      if (mirrorSaveTimerRef.current !== null) {
        window.clearTimeout(mirrorSaveTimerRef.current)
      }
      mirrorSaveTimerRef.current = window.setTimeout(
        () => {
          mirrorSaveTimerRef.current = null
          if (bootStateRef.current !== "ready") return
          mirrorQueueRef.current = mirrorQueueRef.current
            .then(() => publishCurrentMirror(editor))
            .catch((error) => {
              const message = errorMessage(error, "本机画布安全副本保存失败")
              setBackupStatusError(message)
              setToastMessage(message)
            })
        },
        immediate ? 0 : 900
      )
    },
    [publishCurrentMirror]
  )

  useEffect(() => {
    const saveToSelectedWorkspace = () => {
      const editor = editorRef.current
      if (editor && bootStateRef.current === "ready") {
        scheduleWorkspaceSave(editor, true)
      }
    }
    window.addEventListener(
      CANVAS_WORKSPACE_CHANGED_EVENT,
      saveToSelectedWorkspace
    )
    return () =>
      window.removeEventListener(
        CANVAS_WORKSPACE_CHANGED_EVENT,
        saveToSelectedWorkspace
      )
  }, [scheduleWorkspaceSave])

  useEffect(() => {
    const showWorkspacePersistenceError = (event: Event) => {
      const detail = (event as CustomEvent<CanvasWorkspacePersistenceErrorDetail>)
        .detail
      if (detail?.message) {
        setWorkspacePersistenceError(detail.message)
        setToastMessage(detail.message)
      }
    }
    window.addEventListener(
      CANVAS_WORKSPACE_PERSISTENCE_ERROR_EVENT,
      showWorkspacePersistenceError
    )
    return () =>
      window.removeEventListener(
        CANVAS_WORKSPACE_PERSISTENCE_ERROR_EVENT,
        showWorkspacePersistenceError
      )
  }, [])

  const activateCanvas = useCallback(
    (editor: Editor) => {
      if (
        editorRef.current !== editor ||
        bootStateRef.current !== "ready"
      ) return
      if (canvasActivatedRef.current) return
      canvasActivatedRef.current = true
      editor.updateInstanceState({ isReadonly: false })
      migrateVersionLinkArrows(editor)
      migrateLegacyCanvasDataInputs(editor)
      detachNestedCanvasNodeFrames(editor)
      syncAllGeneratedMediaToCanvasFrames(editor)
      migrateLooseImportedImages(editor)
      migrateSliceResultDisplaySizes(editor)
      if (!canvasFileHandlerRegisteredRef.current) {
        canvasFileHandlerRegisteredRef.current = true
        editor.registerExternalContentHandler("files", async (content) => {
          const imageFiles = content.files.filter((file) =>
            file.type.toLowerCase().startsWith("image/")
          )
          const remainingFiles = content.files.filter(
            (file) => !file.type.toLowerCase().startsWith("image/")
          )

          if (imageFiles.length > 0) {
            editor.markHistoryStoppingPoint("import-images")
            try {
              const importedVersions = await importImageFilesIntoCanvas(
                editor,
                imageFiles,
                content.point
              )
              setVersions((current) => [...current, ...importedVersions])
            } catch (reason) {
              setToastMessage(errorMessage(reason, "图片导入失败"))
            }
          }

          if (remainingFiles.length > 0) {
            const assets = (
              await Promise.all(
                remainingFiles.map((file) =>
                  editor.getAssetForExternalContent({ type: "file", file })
                )
              )
            ).filter((asset): asset is TLAsset => Boolean(asset))
            const position = content.point ?? editor.getViewportPageBounds().center
            await createShapesForAssets(editor, assets, position)
          }
        })
      }
      const canvasNameUpdates = editor
        .getCurrentPageShapes()
        .filter(
          (shape): shape is TLFrameShape =>
            shape.type === "frame" && (isImageHolderShape(shape) || isVideoNodeShape(shape))
        )
        .map((shape) => ({
          id: shape.id,
          type: "frame" as const,
          props: {
            name: isVideoNodeShape(shape) ? VIDEO_CANVAS_NAME : IMAGE_CANVAS_NAME,
          },
        }))
      if (canvasNameUpdates.length > 0) editor.updateShapes(canvasNameUpdates)
      const staleVideoLinks = editor
        .getCurrentPageShapes()
        .filter((shape) => {
          const meta = shapeMeta(shape)
          return (
            shape.type === "arrow" &&
            (meta.kind === "video-link" ||
              meta.asuiNode === "video-link" ||
              meta.kind === "version-link" ||
              meta.asuiNode === "version-link")
          )
        })
        .map((shape) => shape.id)
      if (staleVideoLinks.length > 0) {
        editor.deleteShapes(staleVideoLinks)
      }
      const persistedDataNodes = buildCanvasDataGraph(editor)
      const effectiveDataNodes = reconcileCanvasDataGraphState(persistedDataNodes)
      persistCanvasDataGraphNodes(editor, persistedDataNodes, effectiveDataNodes)
      canvasDataRevisionRef.current = new Map(
        effectiveDataNodes.map((node) => [node.id, node.revision])
      )
      syncSelection(editor)
      syncViewportUi(editor)
      scheduleWorkspaceSave(editor)
      scheduleCurrentMirrorSave(editor, true)
      lastSelectionKeyRef.current = editor.getSelectedShapeIds().join("|")
      unlistenRef.current?.()

      const stopDocumentListener = editor.store.listen(() => {
        syncCanvasDataGraphRevisions(editor, canvasDataRevisionRef.current)
        syncSelection(editor)
        scheduleViewportSync(editor)
        scheduleWorkspaceSave(editor)
        scheduleCurrentMirrorSave(editor)
      }, {
        source: "all",
        scope: "document",
      })

      const stopSessionListener = editor.store.listen(() => {
        const selectionKey = editor.getSelectedShapeIds().join("|")
        if (selectionKey !== lastSelectionKeyRef.current) {
          lastSelectionKeyRef.current = selectionKey
          syncSelection(editor)

          const selectedShape = editor.getOnlySelectedShape()
          const outermostCanvasNodeId = getCanvasNodeFrameIdForDirectHit(
            editor,
            selectedShape
          )
          if (
            selectedShape &&
            outermostCanvasNodeId &&
            selectedShape.id !== outermostCanvasNodeId &&
            !editor.isIn("select.crop") &&
            !editor.getCroppingShapeId()
          ) {
            queueMicrotask(() => {
              const currentSelectedShape = editor.getOnlySelectedShape()
              if (
                currentSelectedShape?.id !== selectedShape.id ||
                editor.isIn("select.crop") ||
                editor.getCroppingShapeId()
              ) {
                return
              }

              editor.select(outermostCanvasNodeId)
            })
          }
        }
        scheduleViewportSync(editor)
      }, {
        source: "all",
        scope: "session",
      })

      unlistenRef.current = () => {
        stopDocumentListener()
        stopSessionListener()
      }
    },
    [
      scheduleCurrentMirrorSave,
      scheduleViewportSync,
      scheduleWorkspaceSave,
      syncSelection,
      syncViewportUi,
    ]
  )

  const handleMount = useCallback(
    (editor: Editor) => {
      const generation = ++mountGenerationRef.current
      unlistenRef.current?.()
      unlistenRef.current = null
      canvasActivatedRef.current = false
      canvasFileHandlerRegisteredRef.current = false
      editorRef.current = editor
      const isCurrent = () =>
        mountGenerationRef.current === generation &&
        editorRef.current === editor
      applyAsuiCanvasTheme(editor)
      editor.user.updateUserPreferences({
        colorScheme: "dark",
        isSnapMode: readPreferences().snapMode,
      })
      editor.updateInstanceState({ isReadonly: true })
      transitionBootState("hydrating")

      void runGuardedCanvasBoot({
        api: backupApi,
        capture: () => captureBrowserCanvas(editor),
        isCurrent,
        onVersions: (hydratedVersions) => {
          const next = [...hydratedVersions]
          versionsRef.current = next
          setVersions(next)
        },
        onState: transitionBootState,
        onResolved: (resolution) => {
          untouchedCaptureRef.current = resolution.capture
          serverRevisionRef.current = resolution.serverState?.revision ?? null
          setCanvasRevision(resolution.serverState?.revision ?? resolution.capture.revision)
          setPendingRestore(resolution.pendingRestore)
          if (resolution.state === "conflict") {
            setRecoveryComparison(
              resolution.comparison?.status === "browser-new" ||
                resolution.comparison?.status === "conflict"
                ? resolution.comparison
                : null
            )
            return
          }
          if (resolution.state === "restore-pending") return
          if (resolution.comparison?.status === "empty") {
            nextPublishAcknowledgementRef.current = "browser-new"
          }
          setRecoveryComparison(null)
          setRecoveryError("")
          activateCanvas(editor)
        },
        onError: (error) => {
          transitionBootState("conflict")
          setRecoveryError(errorMessage(error, "无法验证浏览器画布与本机安全副本"))
        },
      })

      return () => {
        if (!isCurrent()) return
        mountGenerationRef.current += 1
        unlistenRef.current?.()
        unlistenRef.current = null
        canvasActivatedRef.current = false
        canvasFileHandlerRegisteredRef.current = false
        editorRef.current = null
        canvasCommandBridge.setRecoveryAvailability("pending")
      }
    },
    [activateCanvas, backupApi, transitionBootState]
  )

  const rehydrateCanvasVersions = useCallback((canvas: CanvasDocument) => {
    const next = rehydrateRuntimeVersions(canvas)
    versionsRef.current = next
    setVersions(next)
  }, [])

  const restoreAdapter = useMemo(
    () => ({
      parseCanvas: (canvas: CanvasDocument) => {
        const editor = editorRef.current
        if (!editor) throw new Error("画布尚未准备完成")
        return parseCanvasForEditor(editor, canvas)
      },
      loadParsedCanvas: (snapshot: ReturnType<typeof parseCanvasForEditor>) => {
        const editor = editorRef.current
        if (!editor) throw new Error("画布尚未准备完成")
        editor.loadSnapshot(snapshot)
      },
      clearHistory: () => {
        editorRef.current?.clearHistory()
      },
      captureRevision: async () => {
        const editor = editorRef.current
        if (!editor) throw new Error("画布尚未准备完成")
        return (await captureBrowserCanvas(editor, versionsRef.current)).revision
      },
      rehydrateVersions: rehydrateCanvasVersions,
    }),
    [rehydrateCanvasVersions]
  )

  const finishRecovery = useCallback(
    (revision: string) => {
      const editor = editorRef.current
      if (!editor) throw new Error("画布尚未准备完成")
      serverRevisionRef.current = revision
      setCanvasRevision(revision)
      setPendingRestore(null)
      setRecoveryComparison(null)
      setRecoveryError("")
      setBackupStatusError("")
      transitionBootState("ready")
      activateCanvas(editor)
    },
    [activateCanvas, transitionBootState]
  )

  const useBrowserRecovery = useCallback(async () => {
    const captured = untouchedCaptureRef.current
    const comparison = recoveryComparison
    if (!captured || !comparison) throw new Error("浏览器画布快照不可用")
    setRecoveryBusyAction("use-browser")
    try {
      const state = await backupApi.publish({
        browser: captured.browser,
        baseRevision: comparison.serverRevision,
        acknowledgement: resolveCanvasRecoveryPlan(comparison).publishAcknowledgement,
      })
      finishRecovery(state.revision)
    } finally {
      setRecoveryBusyAction(null)
    }
  }, [backupApi, finishRecovery, recoveryComparison])

  const restoreServerCanvas = useCallback(async () => {
    const editor = editorRef.current
    if (!editor) throw new Error("画布尚未准备完成")
    setRecoveryBusyAction("use-server")
    try {
      const { state, pendingRestore: pending } =
        await backupApi.getState()
      if (pending) {
        setPendingRestore(pending)
        transitionBootState("restore-pending")
        throw new Error("检测到未完成的恢复，请先继续或回滚")
      }
      if (!state) throw new Error("本机安全副本不可用")
      // With no comparison there is nothing telling us the browser is empty,
      // so take the path that keeps a safety copy.
      const needsSafetyCopy = recoveryComparison
        ? resolveCanvasRecoveryPlan(recoveryComparison).captureSafetyCopy
        : true
      const result = needsSafetyCopy
        ? await loadStoredServerCanvasWithSafety({
            api: backupApi,
            serverState: state,
            captureBrowser: () =>
              captureBrowserCanvas(editor, versionsRef.current),
            adapter: restoreAdapter,
          })
        : await loadStoredServerCanvasIntoEmptyBrowser({
            api: backupApi,
            serverState: state,
            adapter: restoreAdapter,
          })
      finishRecovery(result.revision)
    } finally {
      setRecoveryBusyAction(null)
    }
  }, [backupApi, finishRecovery, recoveryComparison, restoreAdapter, transitionBootState])

  useEffect(() => {
    if (!recoveryComparison || recoveryBusyAction) return
    if (!resolveCanvasRecoveryPlan(recoveryComparison).autoRestoreServer) return
    if (
      autoServerRecoveryRevisionRef.current ===
      `${projectId}:${recoveryComparison.serverRevision}`
    ) return
    autoServerRecoveryRevisionRef.current = `${projectId}:${recoveryComparison.serverRevision}`
    void restoreServerCanvas().catch((error) => {
      setRecoveryError(errorMessage(error, "无法自动恢复本机安全副本"))
    })
  }, [projectId, recoveryBusyAction, recoveryComparison, restoreServerCanvas])

  const runPendingRecovery = useCallback(
    async (action: "continue" | "rollback") => {
      const pending = pendingRestore
      if (!pending) throw new Error("没有可继续的恢复记录")
      setRecoveryBusyAction(action)
      try {
        const restored = await resumeCanvasRestore({
          api: backupApi,
          journalId: pending.id,
          action,
          adapter: restoreAdapter,
        })
        finishRecovery(restored.revision)
      } catch (error) {
        const status = await backupApi
          .getPendingRestore()
          .catch(() => pending)
        setPendingRestore(status)
        throw error
      } finally {
        setRecoveryBusyAction(null)
      }
    },
    [backupApi, finishRecovery, pendingRestore, restoreAdapter]
  )

  const restoreFromBackup = useCallback<
    CanvasBackupDialogOperations["restore"]
  >(async (preview, options) => {
    transitionBootState("restore-pending")
    try {
      const restored = await executeCanvasRestore({
        api: backupApi,
        preview,
        adapter: restoreAdapter,
        signal: options.signal,
        onProgress: options.onProgress,
      })
      finishRecovery(restored.revision)
      const editor = editorRef.current
      if (editor) scheduleWorkspaceSave(editor, true)
    } catch (error) {
      const { state, pendingRestore: pending } = await backupApi
        .getState()
        .catch(() => ({ state: null, pendingRestore: null }))
      setPendingRestore(pending)
      if (state) {
        serverRevisionRef.current = state.revision
        setCanvasRevision(state.revision)
      }
      transitionBootState(pending ? "restore-pending" : "ready")
      const editor = editorRef.current
      if (!pending && editor) activateCanvas(editor)
      throw error
    }
  }, [
    activateCanvas,
    backupApi,
    finishRecovery,
    restoreAdapter,
    scheduleWorkspaceSave,
    transitionBootState,
  ])

  const continueBackupRestore = useCallback<
    CanvasBackupDialogOperations["continuePending"]
  >(async (journal, options) => {
    const restored = await resumeCanvasRestore({
      api: backupApi,
      journalId: journal.id,
      action: "continue",
      adapter: restoreAdapter,
      onProgress: options.onProgress,
    })
    finishRecovery(restored.revision)
  }, [backupApi, finishRecovery, restoreAdapter])

  const rollbackBackupRestore = useCallback<
    CanvasBackupDialogOperations["rollbackPending"]
  >(async (journal, options) => {
    const restored = await resumeCanvasRestore({
      api: backupApi,
      journalId: journal.id,
      action: "rollback",
      adapter: restoreAdapter,
      onProgress: options.onProgress,
    })
    finishRecovery(restored.revision)
  }, [backupApi, finishRecovery, restoreAdapter])

  const createAndDownloadCurrentBackup = useCallback<
    CanvasBackupDialogOperations["createAndDownload"]
  >(async (_displayedRevision, signal) => {
    const editor = editorRef.current
    if (!editor || bootStateRef.current !== "ready") {
      throw new CanvasRecoveryPendingError()
    }
    const epoch = readyEpochRef.current
    const isCurrent = () =>
      bootStateRef.current === "ready" &&
      readyEpochRef.current === epoch &&
      editorRef.current === editor
    if (mirrorSaveTimerRef.current !== null) {
      window.clearTimeout(mirrorSaveTimerRef.current)
      mirrorSaveTimerRef.current = null
    }
    await mirrorQueueRef.current
    return createCurrentCanvasManualBackup({
      api: backupApi,
      capture: () => captureBrowserCanvas(editor, versionsRef.current),
      getServerRevision: () => serverRevisionRef.current,
      getAcknowledgement: () => nextPublishAcknowledgementRef.current,
      onPublished: (state) => {
        nextPublishAcknowledgementRef.current = undefined
        serverRevisionRef.current = state.revision
        setCanvasRevision(state.revision)
        setBackupStatusError("")
      },
      signal,
      isCurrent,
    })
  }, [backupApi])

  const backupDialogOperations = useMemo(
    () =>
      // The factory only stores these callbacks. Ref-backed editor state is
      // read later inside user-triggered operations, never during render.
      // eslint-disable-next-line react-hooks/refs
      createCanvasBackupDialogOperations({
        api: backupApi,
        createAndDownload: createAndDownloadCurrentBackup,
        restore: restoreFromBackup,
        continuePending: continueBackupRestore,
        rollbackPending: rollbackBackupRestore,
      }),
    [
      continueBackupRestore,
      backupApi,
      createAndDownloadCurrentBackup,
      restoreFromBackup,
      rollbackBackupRestore,
    ]
  )

  useEffect(() => {
    const editor = editorRef.current
    if (!editor || bootState !== "ready") return
    persistRuntimeVersionsMetadata(editor, versions)
  }, [bootState, versions])

  const handleCanvasPointerDownCapture = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      directCanvasNodePointerRef.current = null
      if (event.button !== 0) return
      if ((event.target as HTMLElement).closest(".canvas-main-toolbar-shell")) return
      if ((event.target as HTMLElement).closest(CANVAS_NODE_INTERACTIVE_SELECTOR)) return
      const editor = editorRef.current
      if (!editor) return
      if (editor.getCurrentToolId() !== "select") return
      if (editor.isIn("select.crop")) return

      const viewportPoint = { x: event.clientX, y: event.clientY }
      const pagePoint = getPagePointFromViewportPoint(editor, viewportPoint)
      const hitShape = editor.getShapeAtPoint(pagePoint, {
        hitInside: true,
        hitFrameInside: true,
        margin: 0,
        renderingOnly: true,
      })
      const canvasNodeId = getCanvasNodeFrameIdForDirectHit(editor, hitShape)
      if (!canvasNodeId) return
      directCanvasNodePointerRef.current = canvasNodeId
      if (editor.getOnlySelectedShapeId() === canvasNodeId) return

      editor.select(canvasNodeId)
      syncSelection(editor)
    },
    [syncSelection]
  )

  const handleCanvasPointerUpCapture = useCallback(() => {
    const canvasNodeId = directCanvasNodePointerRef.current
    directCanvasNodePointerRef.current = null
    if (!canvasNodeId) return

    queueMicrotask(() => {
      const editor = editorRef.current
      if (!editor || editor.isIn("select.crop") || !editor.getShape(canvasNodeId)) return

      editor.select(canvasNodeId)
      syncSelection(editor)
    })
  }, [syncSelection])

  /**
   * Marking is drawing on the result, so the chip just hands the user the draw
   * tool rather than opening a mode of its own; the annotation pipeline already
   * picks up whatever they draw over a node.
   */
  const startAnnotationTool = useCallback(() => {
    editorRef.current?.setCurrentTool("draw")
  }, [])

  const handleCanvasPointerCancelCapture = useCallback(() => {
    directCanvasNodePointerRef.current = null
  }, [])

  const openNodeConnectorMenu = useCallback(
    ({
      sourceShapeId,
      side,
      viewportPoint,
      pagePoint,
    }: {
      sourceShapeId: TLShapeId
      side: ConnectorSide
      viewportPoint: { x: number; y: number }
      pagePoint?: { x: number; y: number }
    }) => {
      // The drop point is stored raw: the menu itself measures its rendered box
      // and clamps against the viewport, so a guessed size here would only be a
      // second, less accurate opinion about where the menu fits.
      setNodeConnectorMenu({
        x: viewportPoint.x,
        y: viewportPoint.y,
        sourceShapeId,
        sourceKind: getCanvasDataNodeKind(editorRef.current?.getShape(sourceShapeId)),
        side,
        pagePoint,
      })
    },
    []
  )

  const createNodeFromConnector = useCallback((itemId: ConnectorMenuItemId) => {
    const editor = editorRef.current
    const menu = nodeConnectorMenu
    const targetKind = connectorMenuTargetKind(itemId)
    if (!editor || !menu || !targetKind) return

    const sourceBounds = editor.getShapePageBounds(menu.sourceShapeId)
    if (!sourceBounds) return

    const config = readApiConfigFromSession()
    const nodeSpec = targetKind === "text"
      ? { width: TEXT_NODE_WIDTH, height: TEXT_NODE_HEIGHT, name: TEXT_CANVAS_NAME }
      : targetKind === "image"
        ? { width: 420, height: 420, name: IMAGE_CANVAS_NAME }
        : targetKind === "video"
          ? { width: 540, height: 320, name: VIDEO_CANVAS_NAME }
          : { width: SCRIPT_NODE_WIDTH, height: SCRIPT_NODE_HEIGHT, name: SCRIPT_CANVAS_NAME }
    const source = toBounds(sourceBounds)
    const targetCenter =
      menu.pagePoint ??
      (menu.side === "right"
        ? { x: source.x + source.w + 260, y: source.y + source.h / 2 }
        : { x: source.x - 260, y: source.y + source.h / 2 })
    const nodeId = createShapeId()
    const placement = placeRootCanvasNode(
      editor,
      {
        x: targetCenter.x - nodeSpec.width / 2,
        y: targetCenter.y - nodeSpec.height / 2,
        w: nodeSpec.width,
        h: nodeSpec.height,
      },
      {
        direction: menu.side === "left" ? "left" : "right",
        margin: 48,
        excludedIds: new Set([menu.sourceShapeId]),
      }
    )

    const nodeMeta = targetKind === "text"
      ? {
          kind: "text-node",
          asuiNode: "text-node",
          asuiMetaVersion: ASUI_META_VERSION,
          editorMode: "starter",
          modelId: config.textModel,
          prompt: "",
          content: "",
          updatedAt: new Date().toISOString(),
        }
      : targetKind === "image"
        ? {
            kind: "image-holder",
            asuiNode: "image-holder",
            asuiMetaVersion: ASUI_META_VERSION,
            size: { width: nodeSpec.width, height: nodeSpec.height },
            sizePreset: "custom",
            layoutMode: "manual",
            modelId: config.model,
            prompt: "",
          }
        : targetKind === "video"
          ? {
              kind: "video-node",
              asuiNode: "video-node",
              asuiMetaVersion: ASUI_META_VERSION,
              status: "draft",
              modelId: config.videoModel,
              prompt: "",
            }
          : {
              kind: "script-node",
              asuiNode: "script-node",
              asuiMetaVersion: ASUI_META_VERSION,
              storyboardSchemaVersion: STORYBOARD_SCHEMA_VERSION,
              scriptSourceText: "",
              storyboardShots: [],
              content: "",
              updatedAt: new Date().toISOString(),
            }

    editor.markHistoryStoppingPoint("create-connected-canvas-node")
    editor.createShape({
      id: nodeId,
      type: "frame",
      parentId: editor.getCurrentPageId(),
      x: placement.x,
      y: placement.y,
      props: {
        w: nodeSpec.width,
        h: nodeSpec.height,
        name: nodeSpec.name,
        ...(targetKind === "image" ? { color: "blue" as const } : {}),
      },
      meta: nodeMeta,
    })

    try {
      connectCanvasDataShapes(editor, menu.sourceShapeId, nodeId)
    } catch (error) {
      editor.deleteShape(nodeId)
      setToastMessage(
        error instanceof CanvasDataGraphError ? error.message : "无法创建数据连线"
      )
      setNodeConnectorMenu(null)
      return
    }

    editor.select(nodeId)
    // The new node is what the user just asked for, so its composer has to open
    // on it. Selecting alone does not do that: the panels read the React
    // selection, which only the explicit sync refreshes.
    syncSelection(editor)
    setDataNodeLinks(getCanvasDataNodeLinks(editor))
    setCanvasDataNodes(getCanvasDataNodeOverlays(editor))
    window.requestAnimationFrame(() => setDataNodeLinks(getCanvasDataNodeLinks(editor)))
    setNodeConnectorMenu(null)
  }, [nodeConnectorMenu, syncSelection])

  const startNodeConnector = useCallback(
    (
      event: ReactPointerEvent<HTMLButtonElement>,
      side: ConnectorSide,
      sourceNode: CanvasDataNodeOverlay
    ) => {
      if (getCanvasDataPorts(sourceNode.kind).outputs.length === 0) return
      event.preventDefault()
      event.stopPropagation()
      nodeConnectorReturnFocusRef.current = event.currentTarget
      event.currentTarget.setPointerCapture(event.pointerId)
      setNodeConnectorMenu(null)
      setNodeInputMenu(null)
      const drag: NodeConnectorDrag = {
        sourceShapeId: sourceNode.id,
        side,
        start: { x: event.clientX, y: event.clientY },
        current: { x: event.clientX, y: event.clientY },
        active: false,
      }
      nodeConnectorDragRef.current = drag
      setNodeConnectorDrag(drag)
      nodeConnectorPointerCleanupRef.current?.()
      const move = (pointerEvent: PointerEvent) => {
        nodeConnectorMoveRef.current(pointerEvent.clientX, pointerEvent.clientY)
      }
      const finish = (pointerEvent: PointerEvent) => {
        nodeConnectorEndRef.current(pointerEvent.clientX, pointerEvent.clientY)
        window.removeEventListener("pointermove", move)
        window.removeEventListener("pointerup", finish)
        window.removeEventListener("pointercancel", cancel)
        nodeConnectorPointerCleanupRef.current = null
      }
      const cancel = () => {
        nodeConnectorDragRef.current = null
        setNodeConnectorDrag(null)
        window.removeEventListener("pointermove", move)
        window.removeEventListener("pointerup", finish)
        window.removeEventListener("pointercancel", cancel)
        nodeConnectorPointerCleanupRef.current = null
      }
      window.addEventListener("pointermove", move)
      window.addEventListener("pointerup", finish)
      window.addEventListener("pointercancel", cancel)
      nodeConnectorPointerCleanupRef.current = () => {
        window.removeEventListener("pointermove", move)
        window.removeEventListener("pointerup", finish)
        window.removeEventListener("pointercancel", cancel)
      }
    },
    []
  )

  useEffect(() => {
    if (!nodeConnectorMenu) return

    const frame = window.requestAnimationFrame(() => {
      nodeConnectorMenuRef.current
        ?.querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus()
    })
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!nodeConnectorMenuRef.current?.contains(event.target as Node)) {
        setNodeConnectorMenu(null)
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNodeConnectorMenu(null)
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer, true)
    document.addEventListener("keydown", closeOnEscape)
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener("pointerdown", closeOnOutsidePointer, true)
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [nodeConnectorMenu])

  useEffect(() => {
    if (nodeConnectorMenu) return
    const returnTarget = nodeConnectorReturnFocusRef.current
    if (!returnTarget?.isConnected) return
    const frame = window.requestAnimationFrame(() => {
      if (returnTarget.isConnected) returnTarget.focus()
      if (nodeConnectorReturnFocusRef.current === returnTarget) {
        nodeConnectorReturnFocusRef.current = null
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [nodeConnectorMenu])

  const handleNodeConnectorMenuKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return
    const items = Array.from(
      nodeConnectorMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
    )
    if (items.length === 0) return
    event.preventDefault()
    const currentIndex = items.indexOf(document.activeElement as HTMLElement)
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? items.length - 1
        : event.key === "ArrowDown"
          ? (currentIndex + 1 + items.length) % items.length
          : (currentIndex - 1 + items.length) % items.length
    items[nextIndex]?.focus()
  }, [])

  const updateNodeConnectorAt = useCallback((clientX: number, clientY: number) => {
    setNodeConnectorDrag((current) => {
      if (!current) return current
      const next = { x: clientX, y: clientY }
      const distance = Math.hypot(next.x - current.start.x, next.y - current.start.y)
      const active = current.active || distance > 8
      const editor = editorRef.current
      if (!active || !editor) {
        const nextDrag = { ...current, current: next, active }
        nodeConnectorDragRef.current = nextDrag
        return nextDrag
      }

      const pagePoint = getPagePointFromViewportPoint(editor, next)
      const hitShape = editor.getShapeAtPoint(pagePoint, {
        hitInside: true,
        hitFrameInside: true,
        renderingOnly: true,
      })
      const targetShapeId = getCanvasDataNodeIdForShape(editor, hitShape) ?? undefined
      let validation: NodeConnectorDrag["validation"]
      let validationMessage: string | undefined
      if (targetShapeId) {
        try {
          const graph = buildEffectiveCanvasDataGraph(editor)
          connectCanvasDataNodes({
            nodes: graph,
            sourceNodeId: current.sourceShapeId,
            targetNodeId: targetShapeId,
            edgeId: "connector-preview",
          })
          validation = "valid"
        } catch (error) {
          validation = "invalid"
          validationMessage =
            error instanceof CanvasDataGraphError ? error.message : "无法连接这两个节点"
        }
      }
      const nextDrag = {
        ...current,
        current: next,
        active,
        targetShapeId,
        validation,
        validationMessage,
      }
      nodeConnectorDragRef.current = nextDrag
      return nextDrag
    })
  }, [])

  const endNodeConnectorAt = useCallback(
    (clientX: number, clientY: number) => {
      const drag = nodeConnectorDragRef.current
      if (!drag) return

      const editor = editorRef.current
      const viewportPoint = drag.active ? { x: clientX, y: clientY } : drag.start
      const pagePoint = editor ? getPagePointFromViewportPoint(editor, viewportPoint) : undefined
      if (editor && drag.active && drag.targetShapeId) {
        if (drag.validation !== "valid") {
          setToastMessage(drag.validationMessage ?? "无法连接这两个节点")
          nodeConnectorDragRef.current = null
          setNodeConnectorDrag(null)
          return
        }
        try {
          editor.markHistoryStoppingPoint("connect-canvas-data-nodes")
          connectCanvasDataShapes(editor, drag.sourceShapeId, drag.targetShapeId)
          setDataNodeLinks(getCanvasDataNodeLinks(editor))
          syncSelection(editor)
          setToastMessage("数据引用已连接；上游变化时下游会标记过期")
        } catch (error) {
          setToastMessage(
            error instanceof CanvasDataGraphError ? error.message : "无法连接这两个节点"
          )
        }
        nodeConnectorDragRef.current = null
        setNodeConnectorDrag(null)
        return
      }
      openNodeConnectorMenu({
        sourceShapeId: drag.sourceShapeId,
        side: drag.side,
        viewportPoint,
        pagePoint: drag.active ? pagePoint : undefined,
      })
      nodeConnectorDragRef.current = null
      setNodeConnectorDrag(null)
    },
    [openNodeConnectorMenu, syncSelection]
  )

  useEffect(() => {
    nodeConnectorMoveRef.current = updateNodeConnectorAt
    nodeConnectorEndRef.current = endNodeConnectorAt
    return () => nodeConnectorPointerCleanupRef.current?.()
  }, [endNodeConnectorAt, updateNodeConnectorAt])

  const openSelectedNodeInputs = useCallback(
    (
      event: ReactPointerEvent<HTMLButtonElement>,
      targetNode: CanvasDataNodeOverlay
    ) => {
      const editor = editorRef.current
      if (!editor) return
      event.preventDefault()
      event.stopPropagation()
      const inputs = getCanvasDataInputSummaries(editor, targetNode.id)
      if (inputs.length === 0) {
        setToastMessage("这个节点还没有上游数据引用")
        return
      }
      const bounds = event.currentTarget.getBoundingClientRect()
      setNodeInputMenu({
        x: Math.max(16, Math.min(bounds.right + 10, window.innerWidth - 292)),
        y: Math.max(180, Math.min(bounds.top + bounds.height / 2, window.innerHeight - 180)),
        targetShapeId: targetNode.id,
        inputs,
      })
      setNodeConnectorMenu(null)
    },
    []
  )

  const removeNodeInput = useCallback(
    (edgeId: string) => {
      const editor = editorRef.current
      const menu = nodeInputMenu
      if (!editor || !menu) return
      const targetShape = editor.getShape(menu.targetShapeId)
      if (!targetShape) return
      const currentMeta = shapeMeta(targetShape)
      const removedEdge = parseCanvasDataInputs(currentMeta).find((edge) => edge.id === edgeId)
      const nextMeta = removeCanvasDataInput(currentMeta, edgeId)
      const remainingEdges = parseCanvasDataInputs(nextMeta)
      const kind = getCanvasDataNodeKind(targetShape)
      const hasOutput = hasCanvasDataNodeOutput(editor, targetShape, kind)
      const nextLegacySource = remainingEdges.find((edge) => edge.dataType === "image")?.sourceNodeId

      editor.markHistoryStoppingPoint("remove-canvas-data-input")
      editor.updateShape({
        id: targetShape.id,
        type: targetShape.type,
        meta: {
          ...nextMeta,
          sourceShapeId: nextLegacySource ?? null,
          dataState: hasOutput ? "stale" : "fresh",
          staleFromNodeIds: hasOutput && removedEdge
            ? Array.from(
                new Set([
                  ...getStringArrayMetaValue(currentMeta, "staleFromNodeIds"),
                  removedEdge.sourceNodeId,
                ])
              )
            : getStringArrayMetaValue(currentMeta, "staleFromNodeIds"),
          staleAt: hasOutput
            ? new Date().toISOString()
            : getStringMetaValue(currentMeta, "staleAt") ?? null,
        },
      })
      const inputs = getCanvasDataInputSummaries(editor, menu.targetShapeId)
      setNodeInputMenu(inputs.length > 0 ? { ...menu, inputs } : null)
      setDataNodeLinks(getCanvasDataNodeLinks(editor))
      syncSelection(editor)
      setToastMessage("已移除数据引用")
    },
    [nodeInputMenu, syncSelection]
  )

  const updateHolderSize = useCallback(
    (nextSize: CanvasSize, nextPreset: CanvasSizePresetId = "custom") => {
      const normalizedSize = normalizeCanvasSize(nextSize)
      setHolderSize(normalizedSize)
      setFloatingSize(normalizedSize)

      const editor = editorRef.current
      if (!editor || selection?.kind !== "holder") return

      const holderId = selection.shapeId as TLShapeId
      const holderShape = editor.getShape(holderId)
      if (!holderShape || (holderShape.type !== "frame" && holderShape.type !== "geo")) return

      const bounds = editor.getShapePageBounds(holderId)
      if (!bounds) return

      const nextX = bounds.x + bounds.w / 2 - normalizedSize.width / 2
      const nextY = bounds.y + bounds.h / 2 - normalizedSize.height / 2

      if (holderShape.type === "frame") {
        editor.updateShape({
          id: holderId,
          type: "frame",
          x: nextX,
          y: nextY,
          props: {
            w: normalizedSize.width,
            h: normalizedSize.height,
            name: IMAGE_CANVAS_NAME,
          },
          meta: {
            ...holderShape.meta,
            kind: "image-holder",
            asuiNode: "image-holder",
            asuiMetaVersion: ASUI_META_VERSION,
            size: normalizedSize,
            sizePreset: nextPreset,
            layoutMode: "manual",
          },
        })
        syncGeneratedMediaToCanvasFrame(editor, holderId, normalizedSize)
        return
      }

      editor.updateShape({
        id: holderId,
        type: "geo",
        x: nextX,
        y: nextY,
        props: {
          w: normalizedSize.width,
          h: normalizedSize.height,
        },
        meta: {
          ...holderShape.meta,
          kind: "image-holder",
          asuiNode: "image-holder",
          asuiMetaVersion: ASUI_META_VERSION,
          size: normalizedSize,
          sizePreset: nextPreset,
          layoutMode: "manual",
        },
      })
    },
    [selection]
  )

  const updateVideoNodeSize = useCallback(
    (nextSize: CanvasSize, nextPreset: CanvasSizePresetId = "custom") => {
      const normalizedSize = normalizeCanvasSize(nextSize)
      setFloatingSize(normalizedSize)

      const editor = editorRef.current
      if (!editor || selection?.kind !== "video") return

      const videoId = selection.shapeId as TLShapeId
      const videoShape = editor.getShape(videoId)
      if (!videoShape || videoShape.type !== "frame") return

      const bounds = editor.getShapePageBounds(videoId)
      if (!bounds) return

      const nextX = bounds.x + bounds.w / 2 - normalizedSize.width / 2
      const nextY = bounds.y + bounds.h / 2 - normalizedSize.height / 2

      editor.updateShape({
        id: videoId,
        type: "frame",
        x: nextX,
        y: nextY,
        props: {
          w: normalizedSize.width,
          h: normalizedSize.height,
          name: VIDEO_CANVAS_NAME,
        },
        meta: {
          ...videoShape.meta,
          kind: "video-node",
          asuiNode: "video-node",
          asuiMetaVersion: ASUI_META_VERSION,
          size: normalizedSize,
          sizePreset: nextPreset,
        },
      })
      syncGeneratedMediaToCanvasFrame(editor, videoId, normalizedSize)
      setDataNodeLinks(getCanvasDataNodeLinks(editor))
    },
    [selection]
  )

  const updateSelectedCanvasSize = useCallback(
    (nextSize: CanvasSize, nextPreset: CanvasSizePresetId = "custom") => {
      if (selection?.kind === "video") {
        updateVideoNodeSize(nextSize, nextPreset)
        return
      }
      updateHolderSize(nextSize, nextPreset)
    },
    [selection?.kind, updateHolderSize, updateVideoNodeSize]
  )

  const applySelectedPreset = useCallback(
    (presetId: CanvasSizePresetId) => {
      updateSelectedCanvasSize(resolveCanvasSizePreset(presetId, floatingSize), presetId)
    },
    [floatingSize, updateSelectedCanvasSize]
  )

  const createHolder = useCallback((atPagePoint?: { x: number; y: number }) => {
    const editor = editorRef.current
    if (!editor) return
    clearGenerationOverlay()
    const center =
      typeof atPagePoint?.x === "number" && typeof atPagePoint?.y === "number"
        ? atPagePoint
        : editor.getViewportPageBounds().center
    const id = createShapeId()
    const placement = placeRootCanvasNode(editor, {
      x: center.x - holderSize.width / 2,
      y: center.y - holderSize.height / 2,
      w: holderSize.width,
      h: holderSize.height,
    })

    editor.createShape({
      id,
      type: "frame",
      parentId: editor.getCurrentPageId(),
      x: placement.x,
      y: placement.y,
      props: {
        w: holderSize.width,
        h: holderSize.height,
        name: IMAGE_CANVAS_NAME,
        color: "blue",
      },
      meta: {
        kind: "image-holder",
        asuiNode: "image-holder",
        asuiMetaVersion: ASUI_META_VERSION,
        size: holderSize,
        sizePreset: "custom",
        layoutMode: "manual",
        modelId: readApiConfigFromSession().model,
        imageGenerationSettings: readPreferences().imageDefaults,
        prompt: "",
      },
    })
    editor.select(id)
    focusCanvasShape(editor, id)
    window.setTimeout(() => {
      const currentEditor = editorRef.current
      if (!currentEditor || currentEditor.getOnlySelectedShapeId() !== id) return
      const viewportBounds = getViewportShapeBounds(currentEditor, id)
      if (!viewportBounds) return
      revealDockedGenerationPanel(currentEditor, id, viewportBounds)
      setGenerationPanelPosition(getFloatingPanelPosition(viewportBounds))
    }, 260)
    setStatus("idle")
    setStatusDetail("")
  }, [clearGenerationOverlay, holderSize])

  const createStandaloneVideoNode = useCallback((atPagePoint?: { x: number; y: number }) => {
    const editor = editorRef.current
    if (!editor) return
    clearGenerationOverlay()

    const center =
      typeof atPagePoint?.x === "number" && typeof atPagePoint?.y === "number"
        ? atPagePoint
        : editor.getViewportPageBounds().center
    const videoWidth = 360
    const videoHeight = 220
    const videoId = createShapeId()
    const placement = placeRootCanvasNode(editor, {
      x: center.x - videoWidth / 2,
      y: center.y - videoHeight / 2,
      w: videoWidth,
      h: videoHeight,
    })

    editor.createShape({
      id: videoId,
      type: "frame",
      parentId: editor.getCurrentPageId(),
      x: placement.x,
      y: placement.y,
      props: {
        w: videoWidth,
        h: videoHeight,
        name: VIDEO_CANVAS_NAME,
      },
      meta: {
        kind: "video-node",
        asuiNode: "video-node",
        asuiMetaVersion: ASUI_META_VERSION,
        status: "draft",
        creationMode: "standalone",
        modelId: readApiConfigFromSession().videoModel,
        prompt: "",
      },
    })

    setVideoPrompt("")
    setVideoReferenceImages([])
    setVideoUploadedReferences([])
    editor.select(videoId)
    focusCanvasShape(editor, videoId)
    setStatus("idle")
    setStatusDetail("")
  }, [clearGenerationOverlay])

  const createTextNode = useCallback((atPagePoint?: { x: number; y: number }) => {
    const editor = editorRef.current
    if (!editor) return
    clearGenerationOverlay()

    const center =
      typeof atPagePoint?.x === "number" && typeof atPagePoint?.y === "number"
        ? atPagePoint
        : editor.getViewportPageBounds().center
    const config = readApiConfigFromSession()
    const textId = createShapeId()
    const placement = placeRootCanvasNode(editor, {
      x: center.x - TEXT_NODE_WIDTH / 2,
      y: center.y - TEXT_NODE_HEIGHT / 2,
      w: TEXT_NODE_WIDTH,
      h: TEXT_NODE_HEIGHT,
    })

    editor.markHistoryStoppingPoint("add-text-node")
    editor.createShape({
      id: textId,
      type: "frame",
      parentId: editor.getCurrentPageId(),
      x: placement.x,
      y: placement.y,
      props: {
        w: TEXT_NODE_WIDTH,
        h: TEXT_NODE_HEIGHT,
        name: TEXT_CANVAS_NAME,
      },
      meta: {
        kind: "text-node",
        asuiNode: "text-node",
        asuiMetaVersion: ASUI_META_VERSION,
        modelId: config.textModel,
        editorMode: "starter",
        prompt: "",
        content: "",
        updatedAt: new Date().toISOString(),
      },
    })

    editor.select(textId)
    focusCanvasShape(editor, textId)
    setStatus("idle")
    setStatusDetail("")
  }, [clearGenerationOverlay])

  const createScriptNode = useCallback((atPagePoint?: { x: number; y: number }) => {
    const editor = editorRef.current
    if (!editor) return
    clearGenerationOverlay()

    const center =
      typeof atPagePoint?.x === "number" && typeof atPagePoint?.y === "number"
        ? atPagePoint
        : editor.getViewportPageBounds().center
    const scriptId = createShapeId()
    const placement = placeRootCanvasNode(editor, {
      x: center.x - SCRIPT_NODE_WIDTH / 2,
      y: center.y - SCRIPT_NODE_HEIGHT / 2,
      w: SCRIPT_NODE_WIDTH,
      h: SCRIPT_NODE_HEIGHT,
    })

    editor.createShape({
      id: scriptId,
      type: "frame",
      parentId: editor.getCurrentPageId(),
      x: placement.x,
      y: placement.y,
      props: {
        w: SCRIPT_NODE_WIDTH,
        h: SCRIPT_NODE_HEIGHT,
        name: SCRIPT_CANVAS_NAME,
      },
      meta: {
        kind: "script-node",
        asuiNode: "script-node",
        asuiMetaVersion: ASUI_META_VERSION,
        storyboardSchemaVersion: STORYBOARD_SCHEMA_VERSION,
        scriptSourceText: "",
        storyboardShots: [],
        content: "",
        updatedAt: new Date().toISOString(),
      },
    })

    editor.select(scriptId)
    focusCanvasShape(editor, scriptId)
    setStatus("idle")
    setStatusDetail("")
  }, [clearGenerationOverlay])

  const convertSelectedNativeText = useCallback(() => {
    const editor = editorRef.current
    const action = nativeTextConversionAction
    if (!editor || !action) return

    const nativeText = editor.getShape(action.shapeId)
    const result = convertNativeTextShapeToAiTextNode(nativeText, {
      defaultModel: readApiConfigFromSession().textModel,
      width: TEXT_NODE_WIDTH,
      height: TEXT_NODE_HEIGHT,
    })
    if (!result.ok) {
      setToastMessage(result.message)
      return
    }

    const textNodeId = createShapeId()
    editor.markHistoryStoppingPoint("convert-native-text-to-ai-node")
    editor.createShape({
      id: textNodeId,
      ...result.shape,
    })
    editor.deleteShape(action.shapeId)
    editor.select(textNodeId)
    setNativeTextConversionAction(null)
    setToastMessage("已转换为可选模型、可连接的 AI 文本节点")
  }, [nativeTextConversionAction])

  const handleCanvasDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const editor = editorRef.current
      if (!editor || bootStateRef.current !== "ready") return

      const pagePoint = editor.screenToPage({ x: event.clientX, y: event.clientY })
      const hitShape = editor.getShapeAtPoint(pagePoint, {
        hitInside: true,
        margin: editor.options.hitTestMargin / editor.getZoomLevel(),
      })

      if (
        !shouldOpenAddNodeMenu({
          toolId: editor.getCurrentToolId(),
          hasShapeAtPoint: Boolean(hitShape),
          isEditing: Boolean(editor.getEditingShapeId()),
        })
      ) {
        return
      }

      event.preventDefault()
      setAddNodeMenu({
        x: event.clientX,
        y: event.clientY,
        pagePoint: { x: pagePoint.x, y: pagePoint.y },
      })
    },
    []
  )

  const handleAddNodeMenuSelect = useCallback(
    (id: AddNodeMenuItemId) => {
      const editor = editorRef.current
      const pagePoint = addNodeMenu?.pagePoint
      if (!editor || !pagePoint || bootStateRef.current !== "ready") return

      switch (id) {
        case "text": {
          createTextNode(pagePoint)
          break
        }
        case "image":
          createHolder(pagePoint)
          break
        case "video":
          createStandaloneVideoNode(pagePoint)
          break
        case "script":
          createScriptNode(pagePoint)
          break
        case "upload":
          addNodeUploadPointRef.current = pagePoint
          addNodeUploadInputRef.current?.click()
          break
        default:
          break
      }
    },
    [addNodeMenu, createHolder, createScriptNode, createStandaloneVideoNode, createTextNode]
  )

  const handleAddNodeUploadChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const input = event.currentTarget
      const files = Array.from(input.files ?? [])
      input.value = ""
      const editor = editorRef.current
      const point = addNodeUploadPointRef.current
      addNodeUploadPointRef.current = null
      if (!editor || files.length === 0 || bootStateRef.current !== "ready") return

      try {
        editor.markHistoryStoppingPoint("add-node-menu-upload")
        const imported = await importImageFilesIntoCanvas(editor, files, point ?? undefined)
        setVersions((current) => [...current, ...imported])
        syncSelection(editor)
      } catch (error) {
        setToastMessage(
          error instanceof Error ? `导入图片失败：${error.message}` : "导入图片失败"
        )
      }
    },
    [syncSelection]
  )

  const updateSelectedImageModel = useCallback((modelId: string) => {
    const normalized = modelId.trim()
    if (!normalized) return
    setImageModel(normalized)
    const editor = editorRef.current
    if (!editor || selection?.kind !== "holder") return
    const shape = editor.getShape(selection.shapeId as TLShapeId)
    if (!shape) return
    editor.markHistoryStoppingPoint("change-image-node-model")
    editor.updateShape({
      id: shape.id,
      type: shape.type,
      meta: withNodeModelId(shapeMeta(shape), normalized),
    })
  }, [selection])

  const updateSelectedImagePrompt = useCallback((value: string) => {
    setPrompt(value)
    const editor = editorRef.current
    if (!editor || selection?.kind !== "holder") return
    const shape = editor.getShape(selection.shapeId as TLShapeId)
    if (!shape) return
    editor.updateShape({
      id: shape.id,
      type: shape.type,
      meta: { ...shapeMeta(shape), prompt: value, promptSource: "manual" },
    })
  }, [selection])

  const updateSelectedImageGenerationSettings = useCallback((next: ImageGenerationSettings) => {
    setImageGenerationSettings(next)
    const editor = editorRef.current
    if (!editor || selection?.kind !== "holder") return
    const shape = editor.getShape(selection.shapeId as TLShapeId)
    const bounds = editor.getShapePageBounds(selection.shapeId as TLShapeId)
    if (!shape || !bounds) return
    editor.markHistoryStoppingPoint("change-image-generation-settings")
    editor.updateShape({
      id: shape.id,
      type: shape.type,
      meta: { ...shapeMeta(shape), imageGenerationSettings: next },
    })
    const [ratioWidth, ratioHeight] = next.aspectRatio.split(":").map(Number)
    const longEdge = Math.max(bounds.w, bounds.h)
    const displaySize = ratioWidth >= ratioHeight
      ? { width: longEdge, height: longEdge * ratioHeight / ratioWidth }
      : { width: longEdge * ratioWidth / ratioHeight, height: longEdge }
    updateHolderSize(displaySize, "custom")
  }, [selection, updateHolderSize])

  const updateSelectedVideoModel = useCallback((modelId: string) => {
    const normalized = modelId.trim()
    if (!normalized) return
    setVideoModel(normalized)
    const editor = editorRef.current
    if (!editor || selection?.kind !== "video") return
    const shape = editor.getShape(selection.shapeId as TLShapeId)
    if (!shape) return
    editor.markHistoryStoppingPoint("change-video-node-model")
    editor.updateShape({
      id: shape.id,
      type: shape.type,
      meta: withNodeModelId(shapeMeta(shape), normalized),
    })
  }, [selection])

  const updateSelectedVideoPrompt = useCallback((value: string) => {
    setVideoPrompt(value)
    const editor = editorRef.current
    if (!editor || selection?.kind !== "video") return
    const shape = editor.getShape(selection.shapeId as TLShapeId)
    if (!shape) return
    editor.updateShape({
      id: shape.id,
      type: shape.type,
      meta: { ...shapeMeta(shape), prompt: value },
    })
  }, [selection])

  /**
   * The composer's own prompt lives beside the node's content, not in place of
   * it: the node body holds the generated text, and re-opening the node has to
   * bring back the instruction that produced it.
   */
  const updateSelectedTextPrompt = useCallback((value: string) => {
    setTextPrompt(value)
    const editor = editorRef.current
    if (!editor || selection?.kind !== "text") return
    const shape = editor.getShape(selection.shapeId as TLShapeId)
    if (!shape) return
    editor.updateShape({
      id: shape.id,
      type: shape.type,
      meta: {
        ...shapeMeta(shape),
        composerPrompt: value,
        composerPromptPending: Boolean(value.trim()),
      },
    })
  }, [selection])

  const updateSelectedTextModel = useCallback((modelId: string) => {
    const normalized = modelId.trim()
    if (!normalized) return
    setTextModel(normalized)
    const editor = editorRef.current
    if (!editor || selection?.kind !== "text") return
    const shape = editor.getShape(selection.shapeId as TLShapeId)
    if (!shape) return
    editor.markHistoryStoppingPoint("change-text-node-model")
    editor.updateShape({
      id: shape.id,
      type: shape.type,
      meta: withNodeModelId(shapeMeta(shape), normalized),
    })
  }, [selection])

  const generateTextNodeContent = useCallback(async () => {
    const editor = editorRef.current
    if (!editor || selection?.kind !== "text" || textStatus === "generating") return
    const textShapeId = selection.shapeId as TLShapeId
    const textShape = editor.getShape(textShapeId)
    if (!textShape) return
    const currentContent = getStringMetaValue(shapeMeta(textShape), "content") ?? ""
    const upstreamText = getCanvasDataTextInputs(editor, textShapeId).flatMap((input) =>
      input.value ? [input.value] : []
    )
    if (!textPrompt.trim() && upstreamText.length === 0) {
      setTextStatus("error")
      setTextStatusDetail("请先写下你想生成的内容")
      return
    }
    const config = readApiConfigFromSession()
    const selectedModel = textModel.trim() || config.textModel.trim()
    const inferenceReadyModels = listCatalogModels(readModelCatalogFromSession(), {
      connectionId: config.textConnectionId || undefined,
      baseUrl: config.textBaseUrl,
      modality: "text",
      onlyAvailable: true,
    })
    if (!selectedModel || !inferenceReadyModels.includes(selectedModel)) {
      setTextStatus("error")
      setTextStatusDetail("当前文字模型尚未通过真实推理检测，请先到 API 配置中检测模型")
      return
    }

    setTextStatus("generating")
    setTextStatusDetail("正在生成文本…")
    try {
      const iterationContext = buildTextIterationContext({ currentContent, upstreamText })
      const response = await fetch("/api/text/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: selectedModel,
          prompt: textPrompt,
          ...(iterationContext.length > 0 ? { upstreamText: iterationContext } : {}),
        }),
      })
      const payload = (await response.json().catch(() => null)) as
        | { content?: string; error?: string }
        | null
      if (!response.ok || !payload?.content) {
        throw new Error(payload?.error ?? "文本生成失败")
      }

      const shape = editor.getShape(textShapeId)
      if (!shape) return
      editor.markHistoryStoppingPoint("generate-text-node-content")
      editor.updateShape({
        id: shape.id,
        type: shape.type,
        meta: completeTextIterationMeta(shapeMeta(shape), {
          content: payload.content,
          updatedAt: new Date().toISOString(),
        }),
      })
      // Downstream nodes go stale on their own: the graph sync watches node
      // revisions, and the content change bumps this node's.
      setDataNodeLinks(getCanvasDataNodeLinks(editor))
      setCanvasDataNodes(getCanvasDataNodeOverlays(editor))
      setSelectedTextContent(payload.content)
      setTextPrompt("")
      setTextStatus("idle")
      setTextStatusDetail("")
    } catch (error) {
      setTextStatus("error")
      setTextStatusDetail(error instanceof Error ? error.message : "文本生成失败")
    }
  }, [selection, textModel, textPrompt, textStatus])

  const fillHolder = useCallback(async (options: { rethrow?: boolean } = {}) => {
    const editor = editorRef.current
    if (!editor || selection?.kind !== "holder") return
    const holderId = selection.shapeId as TLShapeId
    const bounds = editor.getShapePageBounds(holderId)
    if (!bounds) return

    const promptTransfer = resolveCanvasPromptTransfer(
      prompt,
      getCanvasDataTextInputs(editor, holderId)
    )
    const gate = resolveGenerationGate({
      nodeDataState: getEffectiveCanvasDataNodeState(editor, holderId),
      transferState: promptTransfer.state,
      hasUsablePrompt: hasUsableCanvasTextPrompt([promptTransfer.prompt]),
    })
    if (!gate.allowed) {
      setStatus("error")
      setStatusDetail(gate.message)
      setToastMessage(gate.message)
      return
    }

    showGenerationOverlay(holderId, "正在生成图片", "shaping")
    setStatus("generating")
    setStatusDetail("")
    const controller = beginCancellableGeneration()
    try {
      const imageBounds = toBounds(bounds)
      const effectivePrompt = promptTransfer.prompt
      const requestSize = imageDimensionsForSettings(imageGenerationSettings)
      const generatedVersions: ImageVersion[] = []
      for (let index = 0; index < imageGenerationSettings.count; index += 1) {
        generatedVersions.push(await persistImageVersion(
          await generateImageVersion({
            prompt: effectivePrompt,
            bounds: imageBounds,
            requestSize,
            quality: imageGenerationSettings.quality,
            referenceImageSrcs: [...imageNodeReferenceImages, ...referenceImages].map(
              (image) => image.src
            ),
            modelId: imageModel,
            signal: controller.signal,
          })
        ))
      }
      const [version, ...additionalVersions] = generatedVersions
      if (!version) throw new Error("图片服务未返回结果")
      const holderShape = editor.getShape(holderId)
      const imageId =
        holderShape?.type === "frame"
          ? createImageShape(
              editor,
              version,
              {
                x: 0,
                y: 0,
                w: imageBounds.w,
                h: imageBounds.h,
              },
              { parentId: holderId }
            )
          : createImageShape(editor, version, imageBounds)
      if (holderShape) {
        editor.updateShape({
          id: holderId,
          type: holderShape.type,
          meta: composeHolderMeta({
            existingMeta: holderShape.meta,
            imageShapeId: imageId,
            versionId: version.versionId,
            generation: {
              modelId: imageModel,
              prompt: prompt.trim(),
              resolvedPrompt: effectivePrompt,
              imageGenerationSettings,
            },
          }),
        })
      }
      additionalVersions.forEach((additionalVersion, index) => {
        const placement = placeRootCanvasNode(
          editor,
          resolveAdditionalVersionPlacement({ base: imageBounds, index })
        )
        createImageHolderWithImage(editor, additionalVersion, placement)
      })
      editor.select(holderId)
      setVersions((current) => [...current, ...generatedVersions])
      setStatus("success")
      clearGenerationOverlay()
    } catch (error) {
      const outcome = resolveGenerationOutcome(error)
      editor.select(holderId)
      clearGenerationOverlay()
      if (outcome.kind === "cancelled") {
        setStatus("idle")
        setStatusDetail("")
        setToastMessage(outcome.message)
        return
      }
      console.error("Failed to fill image holder", error)
      const message = generationErrorMessage(error)
      setStatus("error")
      setStatusDetail(message)
      setToastMessage(message)
      if (options.rethrow) throw error
    } finally {
      endCancellableGeneration(controller)
    }
  }, [beginCancellableGeneration, clearGenerationOverlay, endCancellableGeneration, imageGenerationSettings, imageModel, imageNodeReferenceImages, prompt, referenceImages, selection, showGenerationOverlay])

  /**
   * Generate a new version from annotations on one image.
   *
   * Serves both the single-annotation and the all-annotations entry points:
   * they are the same operation at N=1 and N>1, and `resolveAnnotationEditPlan`
   * holds everything that actually differs between them.
   */
  const runAnnotationEdit = useCallback(
    async (intent: AnnotationEditIntent, options: { rethrow?: boolean } = {}) => {
      const editor = editorRef.current
      if (!editor) return
      const plan = resolveAnnotationEditPlan(intent)
      const sourceImageId = plan.imageId as TLShapeId
      const sourceBounds = editor.getShapePageBounds(sourceImageId)
      if (!sourceBounds) return
      const source = versions.find((version) => version.versionId === plan.versionId)

      showGenerationOverlay(sourceImageId, plan.overlayLabel, plan.overlayPhase, "scan-light")
      setStatus("editing")
      setStatusDetail("")
      const controller = beginCancellableGeneration()
      try {
        await new Promise((resolve) => window.setTimeout(resolve, 650))
        const imageBounds = placeVersionBesideSource(editor, sourceImageId, toBounds(sourceBounds))
        const relatedAnnotationIds = getRelatedAnnotationIdsForReference(
          editor,
          sourceImageId,
          plan.annotationIds as TLShapeId[]
        )
        const sourceImageSrc =
          (await exportAnnotatedReferenceImage(editor, sourceImageId, relatedAnnotationIds).catch(
            (error) => {
              console.warn("Failed to export annotated reference image", error)
              return null
            }
          )) ??
          source?.src ??
          getImageShapeSource(editor, sourceImageId) ??
          undefined

        // A single annotation carries no text of its own until the nearby
        // group is read; a multi edit already resolved each annotation's text.
        const annotations: ResolvedAnnotation[] =
          intent.kind === "single"
            ? [
                {
                  annotationId: intent.annotationId,
                  imageId: plan.imageId,
                  versionId: plan.versionId,
                  text: getFeedbackFromAnnotationGroup(
                    editor,
                    intent.annotationId as TLShapeId,
                    relatedAnnotationIds
                  ),
                },
              ]
            : [...intent.annotations]

        console.info("[asui-canvas] annotation edit", {
          kind: plan.kind,
          imageId: plan.imageId,
          versionId: plan.versionId,
          annotationCount: plan.annotationIds.length,
          relatedAnnotationCount: relatedAnnotationIds.length,
          annotations: annotations.map((item) => item.text),
        })
        if (plan.statusDetail) setStatusDetail(plan.statusDetail)

        const version = await persistImageVersion(
          await generateImageVersion({
            prompt: source?.prompt ?? prompt,
            feedbackItems: buildUnderstoodAnnotationFeedbackItems(editor, sourceImageId, annotations),
            parentVersionId: parentVersionIdFromCanvasVersionId(plan.versionId),
            bounds: imageBounds,
            requestSize: resolveEditRequestSize(source, sourceBounds),
            sourceImageSrc,
            signal: controller.signal,
          })
        )
        const { holderId, imageId } = createImageHolderWithImage(editor, version, imageBounds)
        attachVersionLinkToImage(editor, imageId, sourceImageId, [...plan.annotationIds])
        setVersionNodeLinks(getVersionNodeLinks(editor))
        editor.select(holderId)
        focusCanvasShape(editor, holderId, 240)
        setVersions((current) => [...current, version])
        setStatus("success")
        clearGenerationOverlay()
      } catch (error) {
        const outcome = resolveGenerationOutcome(error)
        clearGenerationOverlay()
        if (outcome.kind === "cancelled") {
          setStatus("idle")
          setStatusDetail("")
          setToastMessage(outcome.message)
          return
        }
        console.error(plan.failureLabel, error)
        const message = generationErrorMessage(error)
        setStatus("error")
        setStatusDetail(message)
        setToastMessage(message)
        if (options.rethrow) throw error
      } finally {
        endCancellableGeneration(controller)
      }
    },
    [
      beginCancellableGeneration,
      clearGenerationOverlay,
      endCancellableGeneration,
      prompt,
      showGenerationOverlay,
      versions,
    ]
  )

  const editFromAnnotation = useCallback(
    async (options: { rethrow?: boolean } = {}) => {
      if (!annotationAction) return
      await runAnnotationEdit(
        {
          kind: "single",
          imageId: annotationAction.imageId,
          versionId: annotationAction.versionId,
          annotationId: annotationAction.annotationId,
        },
        options
      )
    },
    [annotationAction, runAnnotationEdit]
  )

  const cutoutFromAnnotation = useCallback(async () => {
    const editor = editorRef.current
    if (!editor || !annotationAction) return
    const sourceBounds = editor.getShapePageBounds(annotationAction.imageId)
    if (!sourceBounds) return
    const sourceImageSrc = getImageShapeSource(editor, annotationAction.imageId)
    const regionBounds = getCutoutRegionBounds(editor, annotationAction.imageId, annotationAction.annotationId)
    if (!sourceImageSrc || !regionBounds) return

    showGenerationOverlay(annotationAction.imageId, "正在启动抠图服务", "searching", "scan-light")
    setStatus("editing")
    setStatusDetail("正在抠取圈选区域主体")
    try {
      const cropped = await cropImageRegionToDataUrl(sourceImageSrc, toBounds(sourceBounds), regionBounds)
      const version = await runWithAutoManagedCutoutService({
        onPhase: (phase) => {
          const label = cutoutPhaseLabel[phase]
          setStatusDetail(label)
          showGenerationOverlay(
            annotationAction.imageId,
            label,
            phase === "processing" ? "working" : "searching",
            "scan-light"
          )
        },
        run: async () =>
          persistImageVersion(
            await generateCutoutVersion({
              imageSrc: cropped.src,
              width: cropped.width,
              height: cropped.height,
            })
          ),
      })
      const obstacles = editor
        .getCurrentPageShapes()
        .filter((shape) => shape.id !== annotationAction.imageId)
        .map((shape) => editor.getShapePageBounds(shape.id))
        .filter((bounds): bounds is NonNullable<typeof bounds> => Boolean(bounds))
        .map(toBounds)
      const maxDisplayWidth = 320
      const displayScale = Math.min(1, maxDisplayWidth / Math.max(1, regionBounds.w))
      const imageBounds = findClearPlacement({
        anchor: regionBounds,
        width: Math.max(80, regionBounds.w * displayScale),
        height: Math.max(80, regionBounds.h * displayScale),
        obstacles,
        margin: 80,
      })
      const imageId = createImageShape(editor, version, imageBounds)
      editor.select(imageId)
      focusCanvasShape(editor, imageId, 240)
      setVersions((current) => [...current, version])
      setStatus("success")
      setStatusDetail("")
      clearGenerationOverlay()
    } catch (error) {
      console.error("Failed to cut out annotation region", error)
      const message = errorMessage(error, "抠图失败")
      setStatus("error")
      setStatusDetail(message)
      setToastMessage(message)
      clearGenerationOverlay()
    }
  }, [annotationAction, clearGenerationOverlay, showGenerationOverlay])

  const cutoutSelectedHolder = useCallback(async () => {
    const editor = editorRef.current
    if (!editor || selection?.kind !== "holder") return

    const holderId = selection.shapeId as TLShapeId
    const sourceImageId = getLatestImageShapeIdFromHolder(editor, holderId)
    const sourceImageShape = sourceImageId ? editor.getShape(sourceImageId) : null
    const holderBounds = editor.getShapePageBounds(holderId)
    const sourceImageSrc = sourceImageId ? getImageShapeSource(editor, sourceImageId) : null
    if (!sourceImageId || !sourceImageShape || sourceImageShape.type !== "image" || !holderBounds || !sourceImageSrc) {
      return
    }

    const sourceAsset = sourceImageShape.props.assetId
      ? editor.getAsset(sourceImageShape.props.assetId)
      : null
    const sourceWidth =
      sourceAsset?.type === "image"
        ? sourceAsset.props.w
        : Math.max(1, Math.round(holderBounds.w))
    const sourceHeight =
      sourceAsset?.type === "image"
        ? sourceAsset.props.h
        : Math.max(1, Math.round(holderBounds.h))
    const sourceVersionId = getCanvasImageVersionId(sourceImageShape)

    showGenerationOverlay(holderId, "正在启动抠图服务", "searching", "scan-light")
    setStatus("editing")
    setStatusDetail("正在启动抠图服务")

    try {
      const version = await runWithAutoManagedCutoutService({
        onPhase: (phase) => {
          const label = cutoutPhaseLabel[phase]
          setStatusDetail(label)
          showGenerationOverlay(
            holderId,
            label,
            phase === "processing" ? "working" : "searching",
            "scan-light"
          )
        },
        run: async () => {
          const cutoutVersion = await generateCutoutVersion({
            imageSrc: sourceImageSrc,
            width: sourceWidth,
            height: sourceHeight,
          })
          return persistImageVersion({
            ...cutoutVersion,
            parentVersionId: parentVersionIdFromCanvasVersionId(sourceVersionId),
          })
        },
      })
      const obstacles = editor
        .getCurrentPageShapes()
        .filter((shape) => shape.id !== holderId && shape.parentId !== holderId)
        .map((shape) => editor.getShapePageBounds(shape.id))
        .filter((bounds): bounds is NonNullable<typeof bounds> => Boolean(bounds))
        .map(toBounds)
      const resultBounds = findClearPlacement({
        anchor: toBounds(holderBounds),
        width: holderBounds.w,
        height: holderBounds.h,
        obstacles,
        margin: 190,
      })
      const { holderId: resultHolderId, imageId: resultImageId } =
        createImageHolderWithImage(editor, version, resultBounds)
      attachVersionLinkToImage(editor, resultImageId, sourceImageId)
      setVersionNodeLinks(getVersionNodeLinks(editor))
      setVersions((current) => [...current, version])
      editor.select(resultHolderId)
      focusCanvasShape(editor, resultHolderId, 240)
      setStatus("success")
      setStatusDetail("")
      clearGenerationOverlay()
    } catch (error) {
      console.error("Failed to cut out selected image holder", error)
      const message = errorMessage(error, "抠图失败")
      editor.select(holderId)
      setStatus("error")
      setStatusDetail(message)
      setToastMessage(message)
      clearGenerationOverlay()
    }
  }, [clearGenerationOverlay, selection, showGenerationOverlay])

  const editFromAllAnnotations = useCallback(
    async (options: { rethrow?: boolean } = {}) => {
      if (!multiAnnotationAction) return
      await runAnnotationEdit(
        {
          kind: "multi",
          imageId: multiAnnotationAction.imageId,
          versionId: multiAnnotationAction.versionId,
          annotations: multiAnnotationAction.annotations,
        },
        options
      )
    },
    [multiAnnotationAction, runAnnotationEdit]
  )

  const insertCodexResultVersion = useCallback(
    async (version: ImageVersion) => {
      const editor = editorRef.current
      if (!editor) return

      const savedVersion = await persistImageVersion(version)
      const codexContext = codexResultContextRef.current
      const sourceImageId =
        (typeof codexContext?.sourceShapeId === "string" ? (codexContext.sourceShapeId as TLShapeId) : null) ??
        multiAnnotationAction?.imageId ??
        annotationAction?.imageId ??
        findImageShapeByVersionId(editor, savedVersion.parentVersionId)
      const sourceBounds = sourceImageId ? editor.getShapePageBounds(sourceImageId) : null
      const sourceAnnotationIds =
        codexContext?.annotationIds ??
        multiAnnotationAction?.annotations.map((annotation) => annotation.annotationId) ??
        (annotationAction ? [annotationAction.annotationId] : [])

      const selectedHolderId = selection?.kind === "holder" ? (selection.shapeId as TLShapeId) : null
      const selectedHolderShape = selectedHolderId ? editor.getShape(selectedHolderId) : null
      const selectedHolderBounds = selectedHolderId
        ? editor.getShapePageBounds(selectedHolderId)
        : null
      // A holder can receive the image directly only while it is still on the
      // page and still an image holder.
      const selectedHolderReceivable =
        selectedHolderId && selectedHolderBounds && isImageHolderShape(selectedHolderShape)
          ? selectedHolderId
          : null

      const target = resolveWritebackTarget({
        sourceImageId,
        sourceHasBounds: Boolean(sourceBounds),
        selectedHolderId: selectedHolderReceivable,
        annotationIds: sourceAnnotationIds,
      })

      /**
       * The tail all three targets share. `focus` pans to the result; it is
       * skipped when the image landed in the holder the user already has
       * selected and is looking at.
       */
      const commit = (holderId: TLShapeId, { focus }: { focus: boolean }) => {
        editor.select(holderId)
        if (focus) focusCanvasShape(editor, holderId, 240)
        setVersions((current) => [...current, savedVersion])
        setStatus("success")
        setStatusDetail("")
      }

      if (target.kind === "beside-source" && sourceImageId && sourceBounds) {
        const imageBounds = placeVersionBesideSource(editor, sourceImageId, toBounds(sourceBounds))
        const { holderId, imageId } = createImageHolderWithImage(editor, savedVersion, imageBounds)
        attachVersionLinkToImage(editor, imageId, sourceImageId, [...target.annotationIds])
        setVersionNodeLinks(getVersionNodeLinks(editor))
        commit(holderId, { focus: true })
        return
      }

      if (target.kind === "into-holder" && selectedHolderBounds) {
        const holderId = target.holderId as TLShapeId
        const imageBounds = toBounds(selectedHolderBounds)
        const imageId =
          selectedHolderShape?.type === "frame"
            ? createImageShape(
                editor,
                savedVersion,
                { x: 0, y: 0, w: imageBounds.w, h: imageBounds.h },
                { parentId: holderId }
              )
            : createImageShape(editor, savedVersion, imageBounds)
        if (selectedHolderShape) {
          editor.updateShape({
            id: holderId,
            type: selectedHolderShape.type,
            // No `generation`: a Codex result carries none of this canvas's
            // composer state, so the holder keeps the prompt and model it was
            // generated from.
            meta: composeHolderMeta({
              existingMeta: selectedHolderShape.meta,
              imageShapeId: imageId,
              versionId: savedVersion.versionId,
            }),
          })
        }
        commit(holderId, { focus: false })
        return
      }

      const placement = placeRootCanvasNode(
        editor,
        resolveViewportCenteredPlacement({
          image: savedVersion,
          viewport: toBounds(editor.getViewportPageBounds()),
        })
      )
      const { holderId } = createImageHolderWithImage(editor, savedVersion, placement)
      commit(holderId, { focus: true })
    },
    [annotationAction, multiAnnotationAction, selection]
  )

  const waitForCodexTaskResult = useCallback(
    async (taskId: string) => {
      for (let attempt = 0; attempt < 120; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1200))
        const response = await fetch(`/api/codex-tasks?taskId=${encodeURIComponent(taskId)}`)
        if (!response.ok) continue
        const payload = (await response.json()) as {
          task?: {
            status?: string
            error?: string
            result?: {
              message?: string
              version?: ImageVersion
            }
          }
        }

        if (payload.task?.status === "done") {
          if (payload.task.result?.version) {
            await insertCodexResultVersion(payload.task.result.version)
            setToastMessage(payload.task.result.message ?? "Codex 图片任务已完成，结果已插回画布。")
          } else {
            setToastMessage("Codex 图片任务已完成，但没有返回可插入的图片结果。")
          }
          setCodexTaskStatus("idle")
          setCodexTaskId("")
          codexResultContextRef.current = null
          return
        }

        if (payload.task?.status === "failed") {
          setToastMessage(payload.task.error ?? "Codex 图片任务处理失败。")
          setCodexTaskStatus("idle")
          setCodexTaskId("")
          codexResultContextRef.current = null
          return
        }
      }

      setToastMessage("Codex 图片任务仍在处理中；请确认 codex:image-runner 正在运行。")
    },
    [insertCodexResultVersion]
  )

  useEffect(() => {
    if (!codexTaskId || codexTaskStatus !== "generating" || codexPollingTaskRef.current === codexTaskId) return

    codexPollingTaskRef.current = codexTaskId
    void waitForCodexTaskResult(codexTaskId).finally(() => {
      if (codexPollingTaskRef.current === codexTaskId) {
        codexPollingTaskRef.current = ""
      }
    })
  }, [codexTaskId, codexTaskStatus, waitForCodexTaskResult])

  const resolveCodexCanvasContext = useCallback(async () => {
    const editor = editorRef.current
    if (!editor) return {}

    if (multiAnnotationAction) {
      const relatedAnnotationIds = getRelatedAnnotationIdsForReference(
        editor,
        multiAnnotationAction.imageId,
        multiAnnotationAction.annotations.map((annotation) => annotation.annotationId as TLShapeId)
      )
      const referenceImageSrc = await exportAnnotatedReferenceImage(
        editor,
        multiAnnotationAction.imageId,
        relatedAnnotationIds
      ).catch(() => null)

      return {
        sourceShapeId: multiAnnotationAction.imageId,
        versionId: multiAnnotationAction.versionId,
        sourceImageSrc: getImageShapeSource(editor, multiAnnotationAction.imageId) ?? undefined,
        referenceImageSrc: referenceImageSrc ?? undefined,
        feedbackItems: buildUnderstoodAnnotationFeedbackItems(
          editor,
          multiAnnotationAction.imageId,
          multiAnnotationAction.annotations
        ),
      }
    }

    if (annotationAction) {
      const relatedAnnotationIds = getRelatedAnnotationIdsForReference(editor, annotationAction.imageId, [
        annotationAction.annotationId,
      ])
      const referenceImageSrc = await exportAnnotatedReferenceImage(
        editor,
        annotationAction.imageId,
        relatedAnnotationIds
      ).catch(() => null)

      return {
        sourceShapeId: annotationAction.imageId,
        versionId: annotationAction.versionId,
        sourceImageSrc: getImageShapeSource(editor, annotationAction.imageId) ?? undefined,
        referenceImageSrc: referenceImageSrc ?? undefined,
        feedbackItems: buildUnderstoodAnnotationFeedbackItems(editor, annotationAction.imageId, [
          {
            annotationId: annotationAction.annotationId,
            imageId: annotationAction.imageId,
            versionId: annotationAction.versionId,
            text: getFeedbackFromAnnotationGroup(editor, annotationAction.annotationId, relatedAnnotationIds),
          },
        ]),
      }
    }

    if (selection?.kind === "image") {
      const source = getCodexSourceImageFromSelection(editor, selection)
      if (!source) return {}
      const annotations = getImageAnnotationsForGeneration(editor, source.imageId)
      const annotationIds = annotations.map((annotation) => annotation.annotationId as TLShapeId)
      const relatedAnnotationIds = annotationIds.length
        ? getRelatedAnnotationIdsForReference(editor, source.imageId, annotationIds)
        : []
      const referenceImageSrc = relatedAnnotationIds.length
        ? await exportAnnotatedReferenceImage(editor, source.imageId, relatedAnnotationIds).catch(() => null)
        : null

      return {
        sourceShapeId: source.imageId,
        versionId: source.versionId,
        annotationIds,
        sourceImageSrc: getImageShapeSource(editor, source.imageId) ?? undefined,
        referenceImageSrc: referenceImageSrc ?? undefined,
        feedbackItems: annotations.length
          ? buildUnderstoodAnnotationFeedbackItems(editor, source.imageId, annotations)
          : undefined,
        width: Math.round(source.bounds.w),
        height: Math.round(source.bounds.h),
      }
    }

    if (selection?.kind === "holder") {
      const source = getCodexSourceImageFromSelection(editor, selection)
      if (!source) return {}
      const annotations = getImageAnnotationsForGeneration(editor, source.imageId)
      const annotationIds = annotations.map((annotation) => annotation.annotationId as TLShapeId)
      const relatedAnnotationIds = annotationIds.length
        ? getRelatedAnnotationIdsForReference(editor, source.imageId, annotationIds)
        : []
      const referenceImageSrc = relatedAnnotationIds.length
        ? await exportAnnotatedReferenceImage(editor, source.imageId, relatedAnnotationIds).catch(() => null)
        : null

      return {
        sourceShapeId: source.imageId,
        versionId: source.versionId,
        annotationIds,
        sourceImageSrc: getImageShapeSource(editor, source.imageId) ?? undefined,
        referenceImageSrc: referenceImageSrc ?? undefined,
        feedbackItems: annotations.length
          ? buildUnderstoodAnnotationFeedbackItems(editor, source.imageId, annotations)
          : undefined,
        width: Math.round(source.bounds.w),
        height: Math.round(source.bounds.h),
      }
    }

    const selectedPrompt = getPromptFromSelectedAnnotationShapes(editor, editor.getSelectedShapeIds())
    if (selectedPrompt) {
      return {
        annotationIds: editor
          .getSelectedShapeIds()
          .filter((id) => {
            const shape = editor.getShape(id as TLShapeId)
            return isCanvasAnnotationShape(shape)
          }),
        prompt: selectedPrompt,
        width: holderSize.width,
        height: holderSize.height,
      }
    }

    return {}
  }, [annotationAction, holderSize.height, holderSize.width, multiAnnotationAction, selection])

  const stopSlicing = useCallback(() => {
    setSlicingSession(null)
    setSlicingViewportBounds(null)
  }, [])

  const toggleSlicing = useCallback(async () => {
    if (slicingSessionRef.current) {
      stopSlicing()
      return
    }
    const editor = editorRef.current
    if (!editor) return
    const target = getSlicingTarget(editor)
    if (!target) {
      setToastMessage("请先选中一个包含图片的画布")
      return
    }
    let sourceImageSrc = target.sourceImageSrc
    if (sourceImageSrc.startsWith("asset:")) {
      const shape = editor.getShape<TLImageShape>(target.sourceImageId)
      sourceImageSrc = shape?.props.assetId
        ? (await editor.resolveAssetUrl(shape.props.assetId, { shouldResolveToOriginal: true })) ?? sourceImageSrc
        : sourceImageSrc
    }
    const session: CanvasSlicingSession = {
      ...target,
      sourceImageSrc,
      sessionId: `slice-${crypto.randomUUID()}`,
      phase: "menu",
      candidates: [],
      selectedIds: new Set(),
    }
    slicingSessionRef.current = session
    setSlicingSession(session)
    setSlicingViewportBounds(getViewportShapeBounds(editor, target.sourceImageId))
    editor.select(target.sourceHolderId)
  }, [stopSlicing])

  const startAutomaticSlicing = useCallback(async () => {
    const session = slicingSessionRef.current
    if (!session) return
    const config = readApiConfigFromSession()
    if (!config.textBaseUrl || !config.textApiKey || !config.textModel) {
      setToastMessage("一键切图需要先配置支持图片理解的文字模型；手动切图无需模型")
      return
    }
    setSlicingSession((current) => current ? {
      ...current,
      phase: "detecting",
      mode: "automatic",
      isSupplementing: false,
    } : current)
    try {
      const response = await fetch("/api/slices/candidates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceImageSrc: session.sourceImageSrc,
          width: session.sourceWidth,
          height: session.sourceHeight,
          textBaseUrl: config.textBaseUrl,
          textApiKey: config.textApiKey,
          textModel: config.textModel,
        }),
      })
      const payload = await response.json() as {
        isUiDesign?: boolean
        candidates?: SliceCandidate[]
        error?: string
      }
      if (!response.ok) throw new Error(payload.error || "一键切图识别失败")
      const candidates = payload.candidates ?? []
      if (payload.isUiDesign === false || candidates.length === 0) {
        setSlicingSession((current) => current ? { ...current, phase: "menu" } : current)
        setToastMessage("没有识别到可靠的独立素材，可以改用手动切图")
        return
      }
      setSlicingSession((current) => current ? {
        ...current,
        phase: "reviewing",
        candidates,
        selectedIds: new Set(candidates.filter((candidate) => candidate.recommended).map((candidate) => candidate.id)),
      } : current)
    } catch (error) {
      setSlicingSession((current) => current ? { ...current, phase: "menu" } : current)
      setToastMessage(errorMessage(error, "一键切图识别失败"))
    }
  }, [])

  const startManualSlicing = useCallback(() => {
    setSlicingSession((current) => current ? {
      ...current,
      phase: "manual",
      mode: "manual",
      isSupplementing: false,
      candidates: [],
      selectedIds: new Set(),
    } : current)
  }, [])

  const startSupplementalSlicing = useCallback(() => {
    setSlicingSession((current) => current ? {
      ...current,
      phase: "manual",
      isSupplementing: true,
    } : current)
  }, [])

  const addManualSlice = useCallback((rect: SliceRect) => {
    setSlicingSession((current) => {
      if (!current || current.phase !== "manual") return current
      const index = current.candidates.length + 1
      const candidate: SliceCandidate = {
        id: `manual-${crypto.randomUUID()}`,
        name: `manual-slice-${String(index).padStart(2, "0")}`,
        assetType: "region",
        cropMode: "rectangle",
        elementType: "unknown",
        decision: "extract",
        ...rect,
        confidence: 1,
        recommended: true,
      }
      return {
        ...current,
        candidates: [...current.candidates, candidate],
        selectedIds: new Set([...current.selectedIds, candidate.id]),
      }
    })
  }, [])

  const toggleSliceCandidate = useCallback((id: string) => {
    setSlicingSession((current) => {
      if (!current) return current
      const selectedIds = new Set(current.selectedIds)
      if (selectedIds.has(id)) selectedIds.delete(id)
      else selectedIds.add(id)
      return { ...current, selectedIds }
    })
  }, [])

  const updateSliceCandidate = useCallback((id: string, rect: SliceRect) => {
    setSlicingSession((current) => current ? {
      ...current,
      candidates: current.candidates.map((candidate) =>
        candidate.id === id ? { ...candidate, ...rect } : candidate
      ),
    } : current)
  }, [])

  const deleteSliceCandidate = useCallback((id: string) => {
    setSlicingSession((current) => {
      if (!current) return current
      const selectedIds = new Set(current.selectedIds)
      selectedIds.delete(id)
      return {
        ...current,
        candidates: current.candidates.filter((candidate) => candidate.id !== id),
        selectedIds,
      }
    })
  }, [])

  const toggleSliceCropMode = useCallback((id: string) => {
    setSlicingSession((current) => current ? {
      ...current,
      candidates: current.candidates.map((candidate) => candidate.id === id
        ? { ...candidate, cropMode: candidate.cropMode === "transparent" ? "rectangle" : "transparent" }
        : candidate),
    } : current)
  }, [])

  const selectAllSlices = useCallback(() => {
    setSlicingSession((current) => current ? {
      ...current,
      selectedIds: new Set(current.candidates.filter((candidate) => candidate.recommended).map((candidate) => candidate.id)),
    } : current)
  }, [])

  const clearSlices = useCallback(() => {
    setSlicingSession((current) => current ? {
      ...current,
      candidates: current.phase === "manual" ? [] : current.candidates,
      selectedIds: new Set(),
    } : current)
  }, [])

  const openSlicingExportSettings = useCallback(() => {
    setSlicingSession((current) => current ? { ...current, phase: "export-settings" } : current)
  }, [])

  const closeSlicingExportSettings = useCallback(() => {
    setSlicingSession((current) => current ? {
      ...current,
      phase: current.mode === "manual" || current.isSupplementing ? "manual" : "reviewing",
    } : current)
  }, [])

  const exportSelectedSlices = useCallback(async () => {
    const editor = editorRef.current
    const session = slicingSessionRef.current
    if (!editor || !session) return
    const selectedCandidates = session.candidates.filter((candidate) => session.selectedIds.has(candidate.id))
    if (selectedCandidates.length === 0) return
    const sourceBoundsValue = editor.getShapePageBounds(session.sourceImageId)
    if (!sourceBoundsValue) return

    setSlicingSession((current) => current ? { ...current, phase: "exporting" } : current)
    try {
      const response = await fetch("/api/slices/crop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceImageSrc: session.sourceImageSrc, candidates: selectedCandidates }),
      })
      const payload = await response.json() as {
        slices?: Array<{ candidate: SliceCandidate; src: string; width: number; height: number }>
        error?: string
      }
      if (!response.ok || !payload.slices) throw new Error(payload.error || "切图失败")
      const croppedSlices = payload.slices

      editor.markHistoryStoppingPoint("create-image-slices")
      const sourceBounds = toBounds(sourceBoundsValue)
      let slices = croppedSlices
      if (requiresCutoutService(croppedSlices.map((item) => item.candidate))) {
        slices = await runWithAutoManagedCutoutService({
          run: async () => Promise.all(croppedSlices.map(async (item) => {
            if (!needsTransparentCutout(item.candidate)) return item
            const cutoutResponse = await fetch("/api/cutout", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ imageSrc: item.src, width: item.width, height: item.height }),
            })
            const cutoutPayload = await cutoutResponse.json().catch(() => ({})) as {
              version?: { src?: string; width?: number; height?: number }
              error?: string
            }
            if (!cutoutResponse.ok || !cutoutPayload.version?.src) {
              throw new Error(cutoutPayload.error || `透明底处理失败：${item.candidate.name}`)
            }
            return {
              ...item,
              src: cutoutPayload.version.src,
              width: cutoutPayload.version.width ?? item.width,
              height: cutoutPayload.version.height ?? item.height,
            }
          })),
        })
      }
      const layouts = layoutSliceResults({
        candidates: slices.map((item) => item.candidate),
        sourceBounds,
        sourceImageSize: {
          width: session.sourceWidth,
          height: session.sourceHeight,
        },
        occupiedBounds: rootCanvasObstacles(editor),
      })
      const layoutById = new Map(layouts.map((layout) => [layout.candidate.id, layout.bounds]))
      const createdVersions: ImageVersion[] = []
      const resultHolderIds: TLShapeId[] = []
      const createdAt = new Date().toISOString()

      for (const item of slices) {
        const version = await persistImageVersion({
          versionId: `slice-${crypto.randomUUID()}`,
          parentVersionId: session.sourceVersionId,
          prompt: sliceVersionPrompt(item.candidate),
          src: item.src,
          width: item.width,
          height: item.height,
          createdAt,
        })
        const bounds = layoutById.get(item.candidate.id)
        if (!bounds) continue
        const { holderId, imageId } = createImageHolderWithImage(editor, version, bounds, {
          mediaInset: 0,
        })
        const metadata = buildSliceMetadata({
          source: session,
          candidate: item.candidate,
          createdAt,
        })
        const holder = editor.getShape<TLFrameShape>(holderId)
        const image = editor.getShape<TLImageShape>(imageId)
        if (holder) editor.updateShape({
          id: holderId,
          type: "frame",
          props: { name: item.candidate.name },
          meta: {
            ...holder.meta,
            sourceSliceHolderId: session.sourceHolderId,
            sliceMetadata: metadata,
            sliceDisplayLayoutVersion: SLICE_DISPLAY_LAYOUT_VERSION,
          },
        })
        if (image) editor.updateShape({
          id: imageId,
          type: "image",
          meta: { ...image.meta, sliceMetadata: metadata },
        })
        resultHolderIds.push(holderId)
        createdVersions.push(version)
      }

      const sourceHolder = editor.getShape<TLFrameShape>(session.sourceHolderId)
      if (sourceHolder) {
        const existingIds = getStringArrayMetaValue(shapeMeta(sourceHolder), "sliceResultHolderIds")
        editor.updateShape({
          id: sourceHolder.id,
          type: "frame",
          meta: {
            ...sourceHolder.meta,
            sliceResultHolderIds: mergeSliceResultHolderIds(existingIds, resultHolderIds),
            latestSliceSessionId: session.sessionId,
          },
        })
      }
      setVersions((current) => [...current, ...createdVersions])
      editor.select(session.sourceHolderId)
      setSliceResultCount(getSliceResultHolders(editor, session.sourceHolderId).length)
      setSliceDownloadSourceId(session.sourceHolderId)
      stopSlicing()
      setToastMessage(`已生成 ${resultHolderIds.length} 张切图`)
    } catch (error) {
      setSlicingSession((current) => current ? {
        ...current,
        phase: current.mode === "manual" ? "manual" : "reviewing",
      } : current)
      setToastMessage(errorMessage(error, "切图失败"))
    }
  }, [stopSlicing])

  const collectSearchableNodes = useCallback(() => {
    const editor = editorRef.current
    return editor ? getSearchableNodes(editor) : []
  }, [])

  /**
   * Go to a node the search turned up.
   *
   * The zoom is kept where the user had it unless the node cannot fit — see
   * `resolveSearchJump`. Selecting it as well is what makes the node obvious
   * on arrival, since panning alone leaves it looking like any other node.
   */
  const jumpToSearchedNode = useCallback((nodeId: string) => {
    const editor = editorRef.current
    if (!editor) return
    const shapeId = nodeId as TLShapeId
    const pageBounds = editor.getShapePageBounds(shapeId)
    if (!pageBounds) return

    const viewport = editor.getViewportScreenBounds()
    const jump = resolveSearchJump({
      bounds: toBounds(pageBounds),
      viewport: { w: viewport.w, h: viewport.h },
      zoom: editor.getZoomLevel(),
    })

    editor.select(shapeId)
    // `zoomToBounds` centres on the bounds for us, so `jump.center` is
    // implicit here; what this rule decides is the zoom.
    editor.zoomToBounds(toBounds(pageBounds), {
      inset: 80,
      targetZoom: jump.zoom,
      animation: { duration: 260 },
    })
  }, [])

  const bulkExportPlan = useMemo(
    () => planBulkExport({ candidates: bulkExportCandidates }),
    [bulkExportCandidates]
  )

  const cancelBulkExport = useCallback(() => {
    bulkExportAbortRef.current?.abort()
  }, [])

  /**
   * Read every planned file, zip it, and hand the archive to the browser.
   *
   * The reads are bounded and their failures collected rather than thrown, so
   * one unreadable node costs that node and the user still gets the rest.
   */
  const runBulkExport = useCallback(async () => {
    const editor = editorRef.current
    if (!editor || bulkExportPlan.files.length === 0 || bulkExportPlan.blocked) return

    const controller = new AbortController()
    bulkExportAbortRef.current = controller
    setBulkExportState("running")
    setBulkExportOutcome(null)
    setBulkExportProgress({ done: 0, total: bulkExportPlan.files.length })

    try {
      const collection = await collectExportEntries({
        files: bulkExportPlan.files,
        signal: controller.signal,
        read: (file) => readBulkExportBytes(editor, file),
        onProgress: (done, total) => setBulkExportProgress({ done, total }),
      })

      if (!collection.aborted && collection.entries.length > 0) {
        const archive = await zipExportEntries(collection.entries)
        triggerBlobDownload(
          new Blob([archive as BlobPart], { type: "application/zip" }),
          bulkExportPlan.archiveName
        )
      }
      setBulkExportOutcome(describeExportOutcome(collection))
    } catch (error) {
      setBulkExportOutcome(
        error instanceof Error && error.message ? `导出失败：${error.message}` : "导出失败"
      )
    } finally {
      bulkExportAbortRef.current = null
      setBulkExportProgress(null)
      setBulkExportState("done")
    }
  }, [bulkExportPlan])

  const dismissBulkExport = useCallback(() => {
    setBulkExportState("idle")
    setBulkExportOutcome(null)
  }, [])

  const downloadSliceArchive = useCallback(async (sourceHolderId?: TLShapeId) => {
    const editor = editorRef.current
    if (!editor) return
    if (sourceHolderId && editor.getShape(sourceHolderId)) {
      editor.select(sourceHolderId)
    }
    const target = getSlicingTarget(editor)
    if (!target) return
    const resultHolders = getSliceResultHolders(editor, target.sourceHolderId)
    const slices = resultHolders.flatMap((holder, index) => {
      const imageId = getLatestImageShapeIdFromHolder(editor, holder.id)
      const src = imageId ? getImageShapeSource(editor, imageId) : null
      if (!imageId || !src) return []
      return [{
        name: `${String(holder.props.name || `slice-${index + 1}`).replace(/[^A-Za-z0-9\u4e00-\u9fff_-]+/g, "-")}.png`,
        src,
        metadata: shapeMeta(holder).sliceMetadata,
      }]
    })
    if (slices.length === 0) {
      setToastMessage("当前画布还没有切图结果")
      return
    }
    try {
      const response = await fetch("/api/slices/archive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          archiveName: `canvas-slices-${new Date().toISOString().slice(0, 10)}`,
          original: { name: `original.${extensionFromSrc(target.sourceImageSrc)}`, src: target.sourceImageSrc },
          slices: slices.map(({ name, src }) => ({ name, src })),
          manifest: {
            version: "2.1.2",
            sourceHolderId: target.sourceHolderId,
            sourceImageId: target.sourceImageId,
            sourceVersionId: target.sourceVersionId,
            sourceImageSize: { width: target.sourceWidth, height: target.sourceHeight },
            slices: slices.map(({ name, metadata }) => ({ name, metadata })),
          },
        }),
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string }
        throw new Error(payload.error || "打包下载失败")
      }
      triggerBlobDownload(await response.blob(), `canvas-slices-${new Date().toISOString().slice(0, 10)}.zip`)
      setToastMessage("切图压缩包已开始下载")
    } catch (error) {
      setToastMessage(errorMessage(error, "打包下载失败"))
    }
  }, [])

  const startSlicingFromAgent = useCallback(async (
    resultNodeIds: string[],
    mode: "automatic" | "manual"
  ) => {
    const editor = editorRef.current
    if (!editor) return
    const holder = resultNodeIds
      .map((id) => editor.getShape(id as TLShapeId))
      .find((shape): shape is TLFrameShape => Boolean(shape && shape.type === "frame" && isImageHolderShape(shape)))
    if (!holder || !getLatestImageShapeIdFromHolder(editor, holder.id)) {
      setToastMessage("没有找到这次生成的图片画布")
      return
    }
    editor.select(holder.id)
    syncSelection(editor)
    await toggleSlicing()
    if (mode === "automatic") await startAutomaticSlicing()
    else startManualSlicing()
  }, [startAutomaticSlicing, startManualSlicing, syncSelection, toggleSlicing])

  const canGenerateFromAnnotation = Boolean(annotationAction) && status !== "editing"
  const canGenerateFromAllAnnotations = Boolean(multiAnnotationAction) && status !== "editing"
  const canCutoutFromAnnotation = Boolean(annotationAction) && status !== "editing"
  const canCutoutSelectedHolder = selection?.kind === "holder" && selectedHolderHasImage
  const openStoryboardWorkflow = useCallback(() => {
    setIsCanvasAgentOpen(true)
    setStoryboardRequestKey((current) => current + 1)
  }, [])
  const fillVideoNode = useCallback(async () => {
    const editor = editorRef.current
    if (selection?.kind !== "video") return
    const videoShape = editor?.getShape(selection.shapeId as TLShapeId)
    if (!editor || !videoShape || videoShape.type !== "frame") return

    const videoBounds = editor.getShapePageBounds(videoShape.id)
    if (!videoBounds) return

    const imageReferenceCount = [...videoReferenceImages, ...videoUploadedReferences].filter(
      (reference) => reference.mediaType !== "video"
    ).length
    const videoReferenceCount = [...videoReferenceImages, ...videoUploadedReferences].filter(
      (reference) => reference.mediaType === "video"
    ).length
    const currentMeta = shapeMeta(videoShape)
    const existingTaskId = typeof currentMeta.videoTaskId === "string" ? currentMeta.videoTaskId : ""
    const isResumableTask =
      Boolean(existingTaskId) &&
      (currentMeta.status === "video-task-created" || currentMeta.status === "generating-video")
    const videoGate = resolveGenerationGate({
      nodeDataState: getEffectiveCanvasDataNodeState(editor, videoShape.id),
      // The video path resolves its prompt below, after the resumable branch.
      hasUsablePrompt: true,
      isResumableTask,
    })
    if (!videoGate.allowed) {
      setStatus("error")
      setStatusDetail(videoGate.message)
      setToastMessage(videoGate.message)
      return
    }
    const {
      prompt: activePrompt,
      modelId: activeModel,
      durationSeconds: activeDurationSeconds,
      resolution: activeResolution,
    } = resolveVideoGenerationParameters({
      isResumableTask,
      meta: currentMeta,
      fallback: {
        prompt: resolveCanvasPromptTransfer(
          videoPrompt,
          getCanvasDataTextInputs(editor, videoShape.id)
        ).prompt,
        modelId: videoModel,
        durationSeconds: videoDurationSeconds,
        resolution: videoResolution,
      },
    })
    const nextMeta = {
      ...currentMeta,
      status: "generating-video",
      prompt: videoPrompt.trim(),
      resolvedPrompt: activePrompt,
      durationSeconds: activeDurationSeconds,
      resolution: activeResolution,
      modelId: activeModel,
      imageReferenceCount,
      videoReferenceCount,
      updatedAt: new Date().toISOString(),
    }

    if (existingTaskId && videoPollingTaskRef.current === existingTaskId) return
    if (existingTaskId) videoPollingTaskRef.current = existingTaskId
    showGenerationOverlay(
      videoShape.id,
      isResumableTask ? "正在恢复视频任务" : "正在提交视频任务",
      isResumableTask ? "searching" : "working"
    )
    setStatus("generating")
    setStatusDetail(isResumableTask ? "正在恢复视频任务" : "正在提交任务")
    editor.updateShape({
      id: videoShape.id,
      type: "frame",
      props: {
        name: VIDEO_CANVAS_NAME,
      },
      meta: nextMeta,
    })

    try {
      const transferableUpstreamReferences = await Promise.all(
        videoReferenceImages.map(async (reference) =>
          reference.mediaType === "video"
            ? reference
            : {
                ...reference,
                src: await normalizeVideoReferenceSource(reference.src, {
                  resolveLocalAsset: (assetId) =>
                    editor.resolveAssetUrl(assetId as TLAssetId, { shouldResolveToOriginal: true }),
                  toDataUrl: compressReferenceBlob,
                }),
              }
        )
      )
      const transferableUploadedReferences = await Promise.all(
        videoUploadedReferences.map(async (reference) =>
          reference.mediaType === "video"
            ? reference
            : {
                ...reference,
                src: await normalizeVideoReferenceSource(reference.src, {
                  resolveLocalAsset: (assetId) =>
                    editor.resolveAssetUrl(assetId as TLAssetId, { shouldResolveToOriginal: true }),
                  toDataUrl: compressReferenceBlob,
                }),
              }
        )
      )
      const sourceImageSrc = transferableUpstreamReferences.find(
        (reference) => reference.mediaType !== "video"
      )?.src
      const task = isResumableTask
        ? {
            taskId: existingTaskId,
            poll: () =>
              pollVideoTaskResult({
                taskId: existingTaskId,
                durationSeconds: activeDurationSeconds,
                resolution: activeResolution,
                modelId: activeModel,
              }),
          }
        : await generateVideoResult({
            prompt: activePrompt,
            sourceImageSrc,
            referenceAssets: [...transferableUpstreamReferences, ...transferableUploadedReferences],
            durationSeconds: activeDurationSeconds,
            resolution: activeResolution,
            modelId: activeModel,
          })
      videoPollingTaskRef.current = task.taskId
      editor.updateShape({
        id: videoShape.id,
        type: "frame",
        meta: {
          ...nextMeta,
          status: "video-task-created",
          videoTaskId: task.taskId,
        },
      })
      setStatusDetail("视频生成中，请稍等")
      showGenerationOverlay(videoShape.id, "正在生成视频", "working")

      let video: Awaited<ReturnType<typeof task.poll>>["video"] | null = null
      for (let attempt = 1; attempt <= 240; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, attempt <= 2 ? 1200 : 2500))
        const pollResult = await task.poll()
        setStatusDetail(pollResult.statusText || "视频生成中，请稍等")
        const currentVideoShape = editor.getShape(videoShape.id)
        if (currentVideoShape) {
          editor.updateShape({
            id: videoShape.id,
            type: "frame",
            meta: {
              ...shapeMeta(currentVideoShape),
              status: "video-task-created",
              videoTaskId: task.taskId,
              pollStatus: pollResult.status,
              statusText: pollResult.statusText,
              pollAttempt: attempt,
              updatedAt: new Date().toISOString(),
            },
          })
        }
        video = pollResult.video
        if (video) break
      }

      if (!video) {
        throw new Error(`视频生成超时，任务 ID：${task.taskId}`)
      }

      const videoId = createVideoShape(editor, {
        src: video.src,
        prompt: activePrompt,
        bounds: {
          x: 0,
          y: 0,
          w: toBounds(videoBounds).w,
          h: toBounds(videoBounds).h,
        },
        parentId: videoShape.id,
        taskId: video.taskId,
      })
      editor.updateShape({
        id: videoShape.id,
        type: "frame",
        meta: {
          ...nextMeta,
          status: "generated-video",
          latestVideoShapeId: videoId,
          videoTaskId: video.taskId ?? task.taskId,
          videoSrc: video.src,
        },
      })
      videoPollingTaskRef.current = ""
      editor.select(videoShape.id)
      setStatus("success")
      setStatusDetail(`${activeDurationSeconds}s · ${activeResolution} · 已生成`)
    } catch (error) {
      console.error("Failed to generate video", error)
      videoPollingTaskRef.current = ""
      const failedMessage = formatVideoGenerationError(error)
      const currentVideoShape = editor.getShape(videoShape.id)
      if (currentVideoShape) {
        editor.updateShape({
          id: videoShape.id,
          type: "frame",
          meta: {
            ...shapeMeta(currentVideoShape),
            status: "failed-video",
            error: failedMessage,
            updatedAt: new Date().toISOString(),
          },
        })
      }
      editor.select(videoShape.id)
      setStatus("error")
      setStatusDetail("")
      setToastMessage(failedMessage)
    } finally {
      clearGenerationOverlay()
    }
  }, [clearGenerationOverlay, selection, showGenerationOverlay, videoDurationSeconds, videoModel, videoPrompt, videoReferenceImages, videoResolution, videoUploadedReferences])

  useEffect(() => {
    const editor = editorRef.current
    if (!editor || selection?.kind !== "video" || status === "generating") return

    const videoShape = editor.getShape(selection.shapeId as TLShapeId)
    const meta = shapeMeta(videoShape)
    const taskId = typeof meta.videoTaskId === "string" ? meta.videoTaskId : ""
    const shouldResume =
      taskId &&
      videoPollingTaskRef.current !== taskId &&
      (meta.status === "video-task-created" || meta.status === "generating-video")

    if (!shouldResume) return
    void fillVideoNode()
  }, [fillVideoNode, selection, status])

  const imageModelChoices = buildNodeModelChoices({
    catalogModels: listCatalogModels(modelCatalog, {
      connectionId: runtimeApiConfig.imageConnectionId || undefined,
      baseUrl: runtimeApiConfig.baseUrl,
      modality: "image",
    }),
    currentModel: imageModel,
    fallbackModel: runtimeApiConfig.model,
  })
  const videoModelChoices = buildNodeModelChoices({
    catalogModels: listCatalogModels(modelCatalog, {
      connectionId: runtimeApiConfig.videoConnectionId || undefined,
      baseUrl: runtimeApiConfig.videoBaseUrl,
      modality: "video",
    }),
    currentModel: videoModel,
    fallbackModel: runtimeApiConfig.videoModel,
  })
  const availableTextModels = listCatalogModels(modelCatalog, {
      connectionId: runtimeApiConfig.textConnectionId || undefined,
      baseUrl: runtimeApiConfig.textBaseUrl,
      modality: "text",
      onlyAvailable: true,
    })
  const textModelChoices = buildNodeModelChoices({
    catalogModels: availableTextModels,
    currentModel: availableTextModels.includes(textModel) ? textModel : "",
    fallbackModel: availableTextModels.includes(runtimeApiConfig.textModel) ? runtimeApiConfig.textModel : "",
  })
  // Derived rather than stored: the reference set and the chosen model both
  // change while a node stays selected, and a stored warning would describe
  // whichever of the two changed last.
  const imageReferenceWarning = checkReferenceUsage({
    modelId: imageModel,
    slot: "image",
    referenceCount: imageNodeReferenceImages.length + referenceImages.length,
  }).warning
  const videoReferenceWarning = checkReferenceUsage({
    modelId: videoModel,
    slot: "video",
    referenceCount: videoReferenceImages.length + videoUploadedReferences.length,
  }).warning
  const selectedDataNodeHasTextInput = selectedDataNodeHasUsableText

  return (
    <CanvasProjectProvider value={{ projectId, persistenceKey }}>
    <div className="flex h-screen min-h-0 overflow-hidden">
    <main className="canvas-app-shell">
      <div
        className="canvas-surface"
        onPointerDownCapture={handleCanvasPointerDownCapture}
        onPointerUpCapture={handleCanvasPointerUpCapture}
        onPointerCancelCapture={handleCanvasPointerCancelCapture}
        onDoubleClick={handleCanvasDoubleClick}
      >
        <CanvasMainToolbarContext.Provider
          value={{
            assistantMode: CANVAS_AGENT_ENABLED ? "agent" : "codex",
            assistantOpen: CANVAS_AGENT_ENABLED ? isCanvasAgentOpen : isCodexTaskOpen,
            assistantBusy: CANVAS_AGENT_ENABLED ? isCanvasAgentBusy : codexTaskStatus === "generating",
            onCreateImageNode: createHolder,
            onCreateVideoNode: createStandaloneVideoNode,
            onToggleAssistant: () => {
              if (CANVAS_AGENT_ENABLED) {
                setIsCanvasAgentOpen((current) => !current)
              } else {
                setIsCodexTaskOpen((current) => !current)
              }
            },
            onOpenApiConfig: () => window.dispatchEvent(new Event("asui:open-api-config")),
            onOpenBackup: () => setBackupOpen(true),
            slicingActive: Boolean(slicingSession),
            sliceResultCount,
            onToggleSlicing: () => void toggleSlicing(),
            onDownloadSliceArchive: () => void downloadSliceArchive(),
          }}
        >
          <Tldraw
            persistenceKey={persistenceKey}
            assetUrls={TLDRAW_ASSET_URLS}
            components={TLDRAW_COMPONENTS}
            overlayUtils={TLDRAW_OVERLAY_UTILS}
            shapeUtils={TLDRAW_SHAPE_UTILS}
            options={TLDRAW_OPTIONS}
            onMount={handleMount}
          />
        </CanvasMainToolbarContext.Provider>
      </div>
      {generationOverlay && (
        <CanvasGenerationStatusOverlay
          bounds={generationOverlay.bounds}
          label={generationOverlay.label}
          state={generationOverlay.state}
          effect={generationOverlay.effect}
          // Only a run this canvas started directly can be stopped here; an
          // Agent-owned run is driven by the task list and stops from there.
          onCancel={generationOverlay.owner === "direct" ? cancelGeneration : undefined}
        />
      )}
      {nativeTextConversionAction && (
        <div
          className="absolute z-[var(--canvas-z-node-control)]"
          style={{
            left: nativeTextConversionAction.x,
            top: nativeTextConversionAction.y,
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <Button
            type="button"
            size="sm"
            className="h-8 gap-1.5 rounded-full px-3 text-xs shadow-xl"
            onClick={convertSelectedNativeText}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            转为 AI 文本节点
          </Button>
        </div>
      )}
      {toastMessage && (
        <div className="canvas-toast" role="status" aria-live="polite">
          <p>{toastMessage}</p>
          {sliceDownloadSourceId && toastMessage.startsWith("已生成") && (
            <button
              type="button"
              className="canvas-toast__action"
              onClick={() => void downloadSliceArchive(sliceDownloadSourceId)}
            >
              <HugeiconsIcon icon={ImageDownloadIcon} size={15} strokeWidth={1.7} />
              打包下载
            </button>
          )}
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="canvas-toast__close"
            aria-label="关闭提示"
            onClick={() => setToastMessage("")}
          >
            ×
          </Button>
        </div>
      )}
      {recoveryError && !recoveryComparison && !pendingRestore && (
        <div
          className="canvas-backup-severe-alert"
          role="alert"
          aria-live="assertive"
        >
          <strong>画布安全校验失败</strong>
          <p>{recoveryError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
          >
            重新载入并重试
          </button>
        </div>
      )}
      {(backupStatusError || workspacePersistenceError) &&
        !recoveryError &&
        bootState === "ready" && (
          <div
            className="canvas-backup-severe-alert"
            role="alert"
            aria-live="assertive"
          >
            <strong>本机安全副本需要处理</strong>
            <p>{backupStatusError || workspacePersistenceError}</p>
            <div className="canvas-backup-severe-alert__actions">
              <button
                type="button"
                onClick={() => setBackupOpen(true)}
              >
                打开备份与恢复
              </button>
              <button
                type="button"
                className="canvas-backup-severe-alert__dismiss"
                onClick={() => {
                  setBackupStatusError("")
                  setWorkspacePersistenceError("")
                }}
              >
                暂时关闭
              </button>
            </div>
          </div>
        )}
      {(bootState === "hydrating" || bootState === "comparing") && (
        <div
          className="canvas-boot-gate"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <span className="canvas-boot-gate__spinner" aria-hidden="true" />
          <strong>
            {bootState === "hydrating"
              ? "正在读取浏览器画布"
              : "正在核对本机安全副本"}
          </strong>
          <span>核对完成前，画布编辑与自动保存保持暂停。</span>
        </div>
      )}
      <CanvasRecoveryGate
        comparison={recoveryComparison}
        pendingRestore={pendingRestore}
        busyAction={recoveryBusyAction}
        onUseBrowser={useBrowserRecovery}
        onUseServer={restoreServerCanvas}
        onContinueRestore={() => runPendingRecovery("continue")}
        onRollbackRestore={() => runPendingRecovery("rollback")}
      />
      <CanvasBackupDialog
        open={backupOpen && Boolean(canvasRevision)}
        revision={canvasRevision ?? "0".repeat(64)}
        operations={backupDialogOperations}
        pendingRestore={pendingRestore}
        onClose={() => setBackupOpen(false)}
      />
      <CanvasAddNodeMenu
        open={Boolean(addNodeMenu)}
        x={addNodeMenu?.x ?? 0}
        y={addNodeMenu?.y ?? 0}
        groups={ADD_NODE_MENU_GROUPS}
        onSelect={handleAddNodeMenuSelect}
        onClose={() => setAddNodeMenu(null)}
      />
      <input
        ref={addNodeUploadInputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => void handleAddNodeUploadChange(event)}
      />
      {slicingSession && slicingViewportBounds && (
        <CanvasSlicingOverlay
          bounds={slicingViewportBounds}
          sourceWidth={slicingSession.sourceWidth}
          sourceHeight={slicingSession.sourceHeight}
          phase={slicingSession.phase}
          candidates={slicingSession.candidates}
          selectedIds={slicingSession.selectedIds}
          onAutomatic={() => void startAutomaticSlicing()}
          onManual={startManualSlicing}
          onSupplementManual={startSupplementalSlicing}
          onAddManual={addManualSlice}
          onUpdateCandidate={updateSliceCandidate}
          onDeleteCandidate={deleteSliceCandidate}
          onToggleCandidate={toggleSliceCandidate}
          onToggleCropMode={toggleSliceCropMode}
          onSelectAll={selectAllSlices}
          onClear={clearSlices}
          onOpenExportSettings={openSlicingExportSettings}
          onCloseExportSettings={closeSlicingExportSettings}
          onExport={() => void exportSelectedSlices()}
          onCancel={stopSlicing}
        />
      )}
      <CanvasNodeLinkLayer links={[...dataNodeLinks, ...versionNodeLinks]} />
      {canvasDataNodes.map((node) => {
        const ports = getCanvasDataPorts(node.kind)
        const inputDataType = node.inputEdges[0]?.dataType ?? ports.inputs[0]?.dataTypes[0]
        const outputDataType = ports.outputs[0]?.dataTypes[0]
        const inputAnchor = connectorAnchor(node.bounds, "left")
        const outputAnchor = connectorAnchor(node.bounds, "right")
        const isDragTarget = nodeConnectorDrag?.active && nodeConnectorDrag.targetShapeId === node.id
        const attraction = isDragTarget
          ? connectorAttraction({ pointer: nodeConnectorDrag.current, anchor: inputAnchor })
          : { x: 0, y: 0 }
        const inputStyle = {
          left: inputAnchor.x,
          top: inputAnchor.y,
          "--connector-attract-x": `${attraction.x}px`,
          "--connector-attract-y": `${attraction.y}px`,
        } as CSSProperties
        const initialSize = node.size

        return (
          <div className="canvas-data-port-group" key={node.id}>
            {(node.kind === "image" || node.kind === "video") && (
              <CanvasMediaNodeOverlay
                bounds={node.bounds}
                zoom={node.zoom}
                kind={node.kind}
                isEmpty={!node.hasOutput}
                dataState={node.dataState}
                inputCount={node.inputEdges.length}
                selected={node.selected}
                viewportWidth={canvasViewportSize.width}
                viewportHeight={canvasViewportSize.height}
                onAction={(actionId) => runMediaNodeAction(actionId, node.id)}
                onResize={initialSize ? (delta) => {
                  const editor = editorRef.current
                  const shape = editor?.getShape(node.id)
                  if (!editor || !shape || shape.type !== "frame") return
                  if (node.kind !== "image" && node.kind !== "video") return
                  const next = resizeCanvasNodeSize({
                    kind: node.kind,
                    initial: initialSize,
                    delta,
                    zoom: editor.getZoomLevel(),
                  })
                  editor.updateShape({
                    id: shape.id,
                    type: shape.type,
                    props: { w: next.width, h: next.height },
                  })
                  syncGeneratedMediaToCanvasFrame(editor, shape.id, {
                    width: next.width,
                    height: next.height,
                  })
                } : undefined}
              />
            )}
            {ports.inputs.length > 0 ? (
              <button
                type="button"
                className={`canvas-data-port canvas-data-port--input${inputDataType ? ` is-type-${inputDataType}` : ""}${node.dataState !== "fresh" ? ` is-${node.dataState}` : ""}${node.selected ? " is-selected" : ""}${isDragTarget ? ` is-attracted is-${nodeConnectorDrag.validation ?? "invalid"}` : ""}`}
                style={inputStyle}
                aria-label={`查看上游数据引用，共 ${node.inputEdges.length} 个`}
                title={node.inputEdges.length > 0 ? `查看 ${node.inputEdges.length} 个上游引用` : "连接输入"}
                onPointerDown={(event) => openSelectedNodeInputs(event, node)}
                onPointerMove={(event) => followConnectorPointer(event, inputAnchor)}
                onPointerLeave={resetConnectorPointer}
              >
                <span className="canvas-data-port__dot" aria-hidden="true" />
              </button>
            ) : null}
            {ports.outputs.length > 0 ? (
              <button
                type="button"
                className={`canvas-data-port canvas-data-port--output${outputDataType ? ` is-type-${outputDataType}` : ""}${node.selected ? " is-selected" : ""}`}
                style={{ left: outputAnchor.x, top: outputAnchor.y }}
                aria-label={`拖动连接${ports.outputs[0]?.label ?? "节点输出"}`}
                title="拖到另一个节点，建立数据引用"
                onPointerDown={(event) => startNodeConnector(event, "right", node)}
                onPointerMove={(event) => {
                  followConnectorPointer(event, outputAnchor)
                  updateNodeConnectorAt(event.clientX, event.clientY)
                }}
                onPointerLeave={resetConnectorPointer}
                onPointerUp={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  nodeConnectorEndRef.current(event.clientX, event.clientY)
                  nodeConnectorPointerCleanupRef.current?.()
                  nodeConnectorPointerCleanupRef.current = null
                }}
                onPointerCancel={() => {
                  nodeConnectorPointerCleanupRef.current?.()
                  nodeConnectorPointerCleanupRef.current = null
                  nodeConnectorDragRef.current = null
                  setNodeConnectorDrag(null)
                }}
              >
                <span className="canvas-data-port__dot" aria-hidden="true">
                  <Plus className="size-2.5" />
                </span>
              </button>
            ) : null}
          </div>
        )
      })}
      {nodeConnectorDrag?.active && (
        <svg
          className={`node-connector-drag-line${nodeConnectorDrag.validation ? ` is-${nodeConnectorDrag.validation}` : ""}`}
          aria-hidden="true"
        >
          <path
            d={`M ${nodeConnectorDrag.start.x} ${nodeConnectorDrag.start.y} C ${
              (nodeConnectorDrag.start.x + nodeConnectorDrag.current.x) / 2
            } ${nodeConnectorDrag.start.y}, ${
              (nodeConnectorDrag.start.x + nodeConnectorDrag.current.x) / 2
            } ${nodeConnectorDrag.current.y}, ${nodeConnectorDrag.current.x} ${nodeConnectorDrag.current.y}`}
          />
          <circle cx={nodeConnectorDrag.current.x} cy={nodeConnectorDrag.current.y} r="7" />
        </svg>
      )}
      {nodeConnectorMenu && (
        <CanvasConnectorMenu
          x={nodeConnectorMenu.x}
          y={nodeConnectorMenu.y}
          sourceKind={nodeConnectorMenu.sourceKind}
          menuRef={nodeConnectorMenuRef}
          onSelect={createNodeFromConnector}
          onKeyDown={handleNodeConnectorMenuKeyDown}
        />
      )}
      {nodeInputMenu && (
        <div
          className="canvas-data-input-menu"
          style={{ left: nodeInputMenu.x, top: nodeInputMenu.y }}
          onPointerDown={(event) => event.stopPropagation()}
          role="dialog"
          aria-label="上游数据引用"
        >
          <div className="canvas-data-input-menu__header">
            <div>
              <strong>上游数据</strong>
              <span>变化后不会自动重跑</span>
            </div>
            <button type="button" onClick={() => setNodeInputMenu(null)} aria-label="关闭上游数据面板">
              ×
            </button>
          </div>
          <div className="canvas-data-input-menu__list">
            {nodeInputMenu.inputs.map((input) => (
              <div className="canvas-data-input-row" key={input.edgeId}>
                <span className={`canvas-data-input-row__type is-${input.dataType}`} aria-hidden="true" />
                <span className="canvas-data-input-row__copy">
                  <strong>{input.label}</strong>
                  <small>{input.status === "current" ? "引用有效" : input.status === "missing" ? "来源已删除" : "来源已更新"}</small>
                </span>
                <button
                  type="button"
                  className="canvas-data-input-row__remove"
                  onClick={() => removeNodeInput(input.edgeId)}
                >
                  移除
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {annotationAction && (
        <div
          className="absolute z-[var(--canvas-z-node-control)] flex gap-2"
          style={{
            left: annotationAction.x,
            top: annotationAction.y,
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <Button
            type="button"
            size="sm"
            className="h-8 gap-1.5 rounded-full px-3 text-xs shadow-xl"
            disabled={!canGenerateFromAnnotation}
            onClick={(event) => {
              event.stopPropagation()
              void editFromAnnotation()
            }}
          >
            {status === "editing" ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            生成
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-8 gap-1.5 rounded-full px-3 text-xs shadow-xl"
            disabled={!canCutoutFromAnnotation}
            onClick={(event) => {
              event.stopPropagation()
              void cutoutFromAnnotation()
            }}
          >
            {status === "editing" ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <Scissors className="size-3.5" />
            )}
            抠图
          </Button>
        </div>
      )}
      {(selection?.kind === "holder" || selection?.kind === "video") && sizeBar && (
        <CanvasSizeFloatingBar
          key={`${selection.kind}-${selection.shapeId}`}
          x={sizeBar.x}
          y={sizeBar.y}
          size={floatingSize}
          presetId={sizeBar.presetId}
          onPresetChange={applySelectedPreset}
          onSizeChange={(nextSize) => updateSelectedCanvasSize(nextSize, "custom")}
          showCutout={selection.kind === "holder"}
          isCuttingOut={status === "editing"}
          onCutout={canCutoutSelectedHolder ? () => void cutoutSelectedHolder() : undefined}
          showStoryboard={selection.kind === "holder"}
          onStoryboard={canCutoutSelectedHolder ? openStoryboardWorkflow : undefined}
        />
      )}
      {multiAnnotationAction && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="absolute z-[var(--canvas-z-node-control)] h-8 gap-1.5 rounded-full px-3 text-xs shadow-xl"
          style={{
            left: multiAnnotationAction.x,
            top: multiAnnotationAction.y,
          }}
          disabled={!canGenerateFromAllAnnotations}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            void editFromAllAnnotations()
          }}
        >
          {status === "editing" ? (
            <LoaderCircle className="size-3.5 animate-spin" />
          ) : (
            <Sparkles className="size-3.5" />
          )}
          全部标注生成
        </Button>
      )}
      {isCodexTaskOpen && (
        <CodexTaskPanel
          selectedShapeIds={selectedShapeIds}
          annotationIds={selectedAnnotationIds}
          prompt={prompt}
          width={holderSize.width}
          height={holderSize.height}
          resolveCanvasContext={resolveCodexCanvasContext}
          onInsertResult={insertCodexResultVersion}
          onTaskQueued={(taskId, context) => {
            codexResultContextRef.current = context
            setCodexTaskId(taskId)
            setCodexTaskStatus("generating")
          }}
          onClose={() => setIsCodexTaskOpen(false)}
        />
      )}
      <CanvasNodeSearch getNodes={collectSearchableNodes} onJump={jumpToSearchedNode} />
      {(bulkExportCandidates.length > 1 || bulkExportState !== "idle") && (
        <CanvasBulkExportBar
          plan={bulkExportPlan}
          state={bulkExportState}
          progress={bulkExportProgress}
          outcome={bulkExportOutcome}
          onExport={() => void runBulkExport()}
          onCancel={cancelBulkExport}
          onDismiss={dismissBulkExport}
        />
      )}
      <CanvasApiConfigDialog />
      {selection?.kind === "holder" && generationPanelPosition && (
        <GenerationPanel
          selection={selection}
          x={generationPanelPosition.x}
          y={generationPanelPosition.y}
          width={generationPanelPosition.width}
          prompt={prompt}
          status={status}
          statusDetail={statusDetail}
          referenceImages={referenceImages}
          lockedReferenceImages={imageNodeReferenceImages}
          linkedTextSources={selectedTextSources}
          hasResult={selectedHolderHasImage}
          onAnnotate={startAnnotationTool}
          hasResolvedPrompt={selectedDataNodeHasTextInput}
          dataState={selectedDataNodeState}
          pendingReferenceCount={pendingReferenceCount}
          referenceWarning={imageReferenceWarning}
          modelId={imageModel}
          availableModels={imageModelChoices}
          imageGenerationSettings={imageGenerationSettings}
          onPromptChange={updateSelectedImagePrompt}
          onReferenceImagesChange={setReferenceImages}
          onModelChange={updateSelectedImageModel}
          onImageGenerationSettingsChange={updateSelectedImageGenerationSettings}
          onFill={fillHolder}
        />
      )}
      {selection?.kind === "text" && generationPanelPosition && (
        <TextNodeComposer
          x={generationPanelPosition.x}
          y={generationPanelPosition.y}
          width={generationPanelPosition.width}
          prompt={textPrompt}
          status={textStatus}
          statusDetail={textStatusDetail}
          modelId={textModel}
          availableModels={textModelChoices}
          currentContent={selectedTextContent}
          linkedTextSources={selectedTextSources}
          onPromptChange={updateSelectedTextPrompt}
          onModelChange={updateSelectedTextModel}
          onGenerate={() => void generateTextNodeContent()}
        />
      )}
      {selection?.kind === "video" && generationPanelPosition && (
        <GenerationPanel
          mode="video"
          selection={selection}
          x={generationPanelPosition.x}
          y={generationPanelPosition.y}
          width={generationPanelPosition.width}
          prompt={videoPrompt}
          status={status}
          statusDetail={statusDetail}
          referenceImages={videoUploadedReferences}
          lockedReferenceImages={videoReferenceImages}
          linkedTextSources={selectedTextSources}
          hasResolvedPrompt={selectedDataNodeHasTextInput}
          dataState={selectedDataNodeState}
          pendingReferenceCount={pendingReferenceCount}
          referenceWarning={videoReferenceWarning}
          videoDurationSeconds={videoDurationSeconds}
          videoResolution={videoResolution}
          modelId={videoModel}
          availableModels={videoModelChoices}
          onPromptChange={updateSelectedVideoPrompt}
          onReferenceImagesChange={setVideoUploadedReferences}
          onVideoDurationChange={setVideoDurationSeconds}
          onVideoResolutionChange={setVideoResolution}
          onModelChange={updateSelectedVideoModel}
          onFill={fillVideoNode}
        />
      )}
    </main>
      {bootState === "ready" && (
        <CanvasAgentReopenHandle
          visible={
            CANVAS_AGENT_ENABLED ? !isCanvasAgentOpen : !isCodexTaskOpen
          }
          label={CANVAS_AGENT_ENABLED ? "画布 Agent" : "Codex"}
          onOpen={() => {
            if (CANVAS_AGENT_ENABLED) {
              setIsCanvasAgentOpen(true)
            } else {
              setIsCodexTaskOpen(true)
            }
          }}
        />
      )}
      {CANVAS_AGENT_ENABLED && bootState === "ready" && (
        <CanvasAgentShell
          projectId={projectId}
          open={isCanvasAgentOpen}
          storyboardRequestKey={storyboardRequestKey}
          selectionKey={agentSelectionContextKey}
          getCanvasContext={getAgentCanvasContext}
          onClearCanvasContext={(selectionId) => {
            const editor = editorRef.current
            if (!editor) return
            const remaining = editor
              .getSelectedShapeIds()
              .filter((shapeId) => shapeId !== selectionId)
            if (remaining.length > 0) {
              editor.select(...remaining)
            } else {
              editor.selectNone()
            }
          }}
          onImportImages={async (files) => {
            if (bootStateRef.current !== "ready") {
              throw new CanvasRecoveryPendingError()
            }
            const editor = editorRef.current
            if (!editor) throw new Error("画布尚未准备完成")
            editor.markHistoryStoppingPoint("agent-import-images")
            const importedVersions = await importImageFilesIntoCanvas(
              editor,
              files
            )
            setVersions((current) => [...current, ...importedVersions])
            syncSelection(editor)
          }}
          onBusyChange={setIsCanvasAgentBusy}
          onForegroundTaskChange={setForegroundAgentTask}
          onStartSlicing={(resultNodeIds, mode) => void startSlicingFromAgent(resultNodeIds, mode)}
          onClose={() => setIsCanvasAgentOpen(false)}
        />
      )}
    </div>
    </CanvasProjectProvider>
  )
}
