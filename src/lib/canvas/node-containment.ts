const CANVAS_NODE_FRAME_KINDS = new Set([
  "image-holder",
  "video-node",
  "agent-prompt",
  "text-node",
  "script-node",
  "3d-preview",
  "3d-model",
])

const MEDIA_CONTAINER_FRAME_KINDS = new Set([
  "image-holder",
  "video-node",
])

type CanvasNodeFrameMeta = Readonly<Record<string, unknown>>

type CanvasHierarchyShape = {
  readonly id: string
  readonly type: string
  readonly parentId: string
  readonly meta?: Readonly<Record<string, unknown>>
}

function canvasNodeFrameKind(meta: CanvasNodeFrameMeta) {
  const kind = typeof meta.kind === "string" ? meta.kind : ""
  const asuiNode = typeof meta.asuiNode === "string" ? meta.asuiNode : ""
  if (CANVAS_NODE_FRAME_KINDS.has(kind)) return kind
  if (CANVAS_NODE_FRAME_KINDS.has(asuiNode)) return asuiNode
  return null
}

export function canvasNodeChildAcceptance(
  parentMeta: CanvasNodeFrameMeta,
  childType: string
): boolean | null {
  const parentKind = canvasNodeFrameKind(parentMeta)
  if (!parentKind) return null
  if (childType === "frame") return false
  return MEDIA_CONTAINER_FRAME_KINDS.has(parentKind)
}

export function findNestedCanvasNodeFrameIds(
  shapes: readonly CanvasHierarchyShape[]
): string[] {
  const shapesById = new Map(shapes.map((shape) => [shape.id, shape]))

  return shapes.flatMap((shape) => {
    if (
      shape.type !== "frame" ||
      !shape.meta ||
      !canvasNodeFrameKind(shape.meta)
    ) {
      return []
    }

    const parent = shapesById.get(shape.parentId)
    if (
      parent?.type !== "frame" ||
      !parent.meta ||
      !canvasNodeFrameKind(parent.meta)
    ) {
      return []
    }

    return [shape.id]
  })
}
