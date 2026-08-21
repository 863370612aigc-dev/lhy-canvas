export type CanvasResizableNodeKind = "text" | "image" | "video" | "script"

type CanvasNodeSize = {
  readonly width: number
  readonly height: number
}

type CanvasNodeResizeInput = {
  readonly kind: CanvasResizableNodeKind
  readonly initial: CanvasNodeSize
  readonly delta: Readonly<{ x: number; y: number }>
  readonly zoom: number
}

export const CANVAS_NODE_MIN_SIZE: Readonly<Record<CanvasResizableNodeKind, CanvasNodeSize>> = {
  text: { width: 160, height: 130 },
  image: { width: 240, height: 180 },
  video: { width: 320, height: 180 },
  script: { width: 360, height: 320 },
}

export function resizeCanvasNodeSize({ kind, initial, delta, zoom }: CanvasNodeResizeInput): CanvasNodeSize {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  const minimum = CANVAS_NODE_MIN_SIZE[kind]
  return {
    width: Math.max(minimum.width, Math.round(initial.width + delta.x / safeZoom)),
    height: Math.max(minimum.height, Math.round(initial.height + delta.y / safeZoom)),
  }
}
