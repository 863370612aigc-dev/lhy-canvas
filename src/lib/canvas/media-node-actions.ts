/**
 * Contract for the action bar that floats above a selected image or video node.
 *
 * The anatomy follows the reference tool: the actions that operate on a single
 * generated result belong to that result, not to a global toolbar where the
 * user must first work out which node is selected. As with the add-node menu,
 * the bar is complete from day one — actions the app cannot perform yet are
 * disabled with a badge rather than hidden, so the bar's shape stays stable
 * while they are built out.
 *
 * `download` is the exception: it is wired now, because a generated result the
 * user cannot get out of the canvas is the one gap that makes the rest moot.
 */

export type MediaNodeActionId =
  | "upscale"
  | "angles"
  | "relight"
  | "grid"
  | "extend"
  | "extract-frame"
  | "download"
  | "expand"

export type MediaNodeKind = "image" | "video"

/** Actions are drawn in group order, with a separator between groups. */
export type MediaNodeActionGroup = "derive" | "output"

export type MediaNodeAction = {
  readonly id: MediaNodeActionId
  readonly label: string
  readonly description: string
  readonly group: MediaNodeActionGroup
  readonly available: boolean
  readonly badge?: string
}

export const MEDIA_NODE_ACTION_COMING_SOON = "即将上线"

type ActionSeed = {
  id: MediaNodeActionId
  label: string
  description: string
  group: MediaNodeActionGroup
  available: boolean
}

const IMAGE_ACTIONS: readonly ActionSeed[] = [
  { id: "upscale", label: "高清放大", description: "提升分辨率与细节", group: "derive", available: false },
  { id: "angles", label: "多角度", description: "围绕同一主体换机位", group: "derive", available: false },
  { id: "relight", label: "打光", description: "重新布光而不改构图", group: "derive", available: false },
  { id: "grid", label: "宫格切分", description: "把整图拆成多张素材", group: "derive", available: false },
  { id: "download", label: "下载原图", description: "按生成时的分辨率保存", group: "output", available: true },
  { id: "expand", label: "放大查看", description: "全屏预览这一张", group: "output", available: false },
]

const VIDEO_ACTIONS: readonly ActionSeed[] = [
  { id: "upscale", label: "高清放大", description: "提升分辨率与细节", group: "derive", available: false },
  { id: "extend", label: "延长视频", description: "从末帧继续生成", group: "derive", available: false },
  { id: "extract-frame", label: "抽取帧", description: "把某一帧存为图片节点", group: "derive", available: false },
  { id: "download", label: "下载原视频", description: "按生成时的分辨率保存", group: "output", available: true },
  { id: "expand", label: "放大查看", description: "全屏预览这一段", group: "output", available: false },
]

function toAction(seed: ActionSeed): MediaNodeAction {
  return seed.available
    ? { ...seed, available: true }
    : { ...seed, available: false, badge: MEDIA_NODE_ACTION_COMING_SOON }
}

export function buildMediaNodeActions(kind: MediaNodeKind): MediaNodeAction[] {
  return (kind === "video" ? VIDEO_ACTIONS : IMAGE_ACTIONS).map(toAction)
}

export type MediaNodeActionBarPlacement = "above" | "below"

export type MediaNodeActionBarPosition = {
  readonly x: number
  readonly y: number
  readonly placement: MediaNodeActionBarPlacement
}

/**
 * Places the bar above the node, flipping below only when there is no room.
 *
 * The bar is screen-space: it keeps one size at every canvas zoom, because a
 * bar that shrank with the node would be unusable at the zoom levels where a
 * user is most likely to be picking one result out of many.
 */
export function placeMediaNodeActionBar(input: {
  readonly nodeBounds: Readonly<{ x: number; y: number; w: number; h: number }>
  readonly barWidth: number
  readonly barHeight: number
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly gap: number
  readonly margin: number
}): MediaNodeActionBarPosition {
  const { nodeBounds, barWidth, barHeight, viewportWidth, viewportHeight, gap, margin } = input

  const above = nodeBounds.y - gap - barHeight
  const below = nodeBounds.y + nodeBounds.h + gap
  const fitsAbove = above >= margin
  const placement: MediaNodeActionBarPlacement = fitsAbove ? "above" : "below"
  const rawY = fitsAbove ? above : below

  // A node taller than the viewport can push the flipped bar off the bottom;
  // clamping keeps it reachable rather than correct-by-formula.
  const maxY = Math.max(margin, viewportHeight - barHeight - margin)
  const y = Math.max(margin, Math.min(rawY, maxY))

  const centered = nodeBounds.x + nodeBounds.w / 2 - barWidth / 2
  const maxX = Math.max(margin, viewportWidth - barWidth - margin)
  const x = Math.max(margin, Math.min(centered, maxX))

  return { x, y, placement }
}
