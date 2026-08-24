"use client"

import { Image as ImageIcon, Video as VideoIcon } from "lucide-react"

import type { CanvasDataState } from "@/lib/canvas/data-graph"
import type { MediaNodeActionId } from "@/lib/canvas/media-node-actions"

import { CanvasNodeHeader, type CanvasNodeStatus } from "./canvas-node-shell"
import { CanvasMediaNodeActions } from "./canvas-media-node-actions"
import { CanvasNodeResizeHandle, type CanvasNodeResizeDelta } from "./canvas-node-resize-handle"

export type CanvasMediaNodeChromeProps = {
  readonly kind: "image" | "video"
  readonly isEmpty: boolean
  readonly dataState: CanvasDataState
  readonly inputCount: number
  readonly onResize?: (delta: CanvasNodeResizeDelta) => void
}

export type CanvasMediaNodeOverlayProps = CanvasMediaNodeChromeProps & {
  readonly zoom: number
  readonly bounds: Readonly<{
    readonly x: number
    readonly y: number
    readonly w: number
    readonly h: number
  }>
  /** The action bar belongs to one chosen result, so it needs both of these. */
  readonly selected?: boolean
  readonly viewportWidth?: number
  readonly viewportHeight?: number
  readonly onAction?: (id: MediaNodeActionId) => void
}

const MEDIA_NODE_COPY = {
  image: { title: "图片节点", icon: ImageIcon },
  video: { title: "视频节点", icon: VideoIcon },
} as const

function statusForMediaNode({
  isEmpty,
  dataState,
  inputCount,
}: Pick<CanvasMediaNodeChromeProps, "isEmpty" | "dataState" | "inputCount">): CanvasNodeStatus | undefined {
  if (dataState === "missing") {
    return { label: "上游引用缺失", tone: "error" }
  }
  if (dataState === "stale") {
    return {
      label: isEmpty ? "上游已更新 · 待生成" : "上游已更新 · 待重跑",
      tone: "stale",
    }
  }

  return inputCount > 0
    ? { label: `${inputCount} 个上游引用`, tone: "connected" }
    : undefined
}

export function CanvasMediaNodeChrome({
  kind,
  isEmpty,
  dataState,
  inputCount,
  onResize,
}: CanvasMediaNodeChromeProps) {
  const copy = MEDIA_NODE_COPY[kind]
  const Icon = copy.icon

  return (
    <div className="canvas-media-node-chrome" data-node-kind={kind}>
      <CanvasNodeHeader
        as="div"
        dragHandle={false}
        icon={<Icon size={16} aria-hidden="true" />}
        title={copy.title}
        subtitle={isEmpty ? "等待 Prompt" : "生成结果"}
        status={statusForMediaNode({ isEmpty, dataState, inputCount })}
      />
      {onResize ? <CanvasNodeResizeHandle ariaLabel={`调整${kind === "image" ? "图片" : "视频"}节点大小`} onResize={onResize} /> : null}
    </div>
  )
}

export function CanvasMediaNodeOverlay({
  bounds,
  zoom,
  kind,
  isEmpty,
  dataState,
  inputCount,
  onResize,
  selected = false,
  viewportWidth,
  viewportHeight,
  onAction,
}: CanvasMediaNodeOverlayProps) {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  const inverseZoomPercent = `${100 / safeZoom}%`
  return (
    <>
      {/* Sibling, not child: the bar is positioned in the same viewport space
          as `bounds`, so nesting it inside the node-positioned layer would
          offset it by the node's own origin. */}
      {/* Nothing to act on until the node holds a result, and nothing to act
          with until the caller supplies the viewport to stay inside. */}
      {selected &&
      !isEmpty &&
      onAction &&
      typeof viewportWidth === "number" &&
      typeof viewportHeight === "number" ? (
        <CanvasMediaNodeActions
          kind={kind}
          nodeBounds={bounds}
          viewportWidth={viewportWidth}
          viewportHeight={viewportHeight}
          onAction={onAction}
        />
      ) : null}
      <div
        className="canvas-media-node-chrome-layer"
        style={{ left: bounds.x, top: bounds.y, width: bounds.w, height: bounds.h }}
      >
      <div
        className="canvas-media-node-chrome-scale"
        style={{
          width: inverseZoomPercent,
          height: inverseZoomPercent,
          transform: `scale(${safeZoom})`,
        }}
      >
        <CanvasMediaNodeChrome
          kind={kind}
          isEmpty={isEmpty}
          dataState={dataState}
          inputCount={inputCount}
        />
      </div>
        {onResize ? <CanvasNodeResizeHandle ariaLabel={`调整${kind === "image" ? "图片" : "视频"}节点大小`} onResize={onResize} /> : null}
      </div>
    </>
  )
}
