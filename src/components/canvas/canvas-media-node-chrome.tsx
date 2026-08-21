"use client"

import { Image as ImageIcon, Video as VideoIcon } from "lucide-react"

import type { CanvasDataState } from "@/lib/canvas/data-graph"

import { CanvasNodeHeader, type CanvasNodeStatus } from "./canvas-node-shell"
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
}: CanvasMediaNodeOverlayProps) {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  const inverseZoomPercent = `${100 / safeZoom}%`

  return (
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
  )
}
