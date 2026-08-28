/**
 * Contract for the "引用该节点生成" menu that opens when a connector drag from a
 * node's output port ends on empty canvas.
 *
 * The menu follows the same rule as the add-node menu and the media action bar:
 * it is complete from day one. Every downstream node kind the product plans to
 * offer is listed in a fixed order, and the ones the app cannot build yet stay
 * visible but disabled with a badge. A menu whose items move between releases
 * costs the user more than a menu with a few greyed rows.
 *
 * Availability also depends on the source: 逐帧拉片 reads a video apart frame by
 * frame, so it can never apply to a text node, and the menu says so by keeping
 * the row disabled rather than by hiding it for some sources and not others.
 */

import type { CanvasDataNodeKind } from "@/lib/canvas/data-graph"

export type ConnectorMenuItemId =
  | "text"
  | "image"
  | "video"
  | "video-edit"
  | "director"
  | "frame-read"
  | "audio"
  | "script"
  | "reference"

/** Node kinds this menu can actually create today. */
export type ConnectorMenuCreatableKind = "text" | "image" | "video" | "script"

export type ConnectorMenuSubItemId = "storyboard" | "voiceover" | "advertising"

export type ConnectorMenuSubItem = {
  readonly id: ConnectorMenuSubItemId
  readonly label: string
  readonly description: string
  readonly available: boolean
  readonly badge?: string
}

export type ConnectorMenuItem = {
  readonly id: ConnectorMenuItemId
  readonly label: string
  readonly description: string
  readonly available: boolean
  /** Product-stage label such as Beta or NEW; shown instead of the generic badge. */
  readonly badge?: string
  readonly submenu?: readonly ConnectorMenuSubItem[]
}

export const CONNECTOR_MENU_TITLE = "引用该节点生成"
export const CONNECTOR_MENU_COMING_SOON = "即将上线"

type ItemSeed = {
  id: ConnectorMenuItemId
  label: string
  description: string
  /** Source kinds this item can read. `null` means every source. */
  sources: readonly CanvasDataNodeKind[] | null
  /** False for a capability that is not built yet, whatever the source is. */
  implemented: boolean
  stage?: string
  submenu?: readonly ConnectorMenuSubItem[]
}

const SCRIPT_SUBMENU: readonly ConnectorMenuSubItem[] = [
  { id: "storyboard", label: "分镜脚本", description: "拆成可逐镜生成的分镜", available: true },
  { id: "voiceover", label: "口播脚本", description: "改写成可直接念的口播稿", available: false, badge: CONNECTOR_MENU_COMING_SOON },
  { id: "advertising", label: "广告脚本", description: "按投放结构重写卖点", available: false, badge: CONNECTOR_MENU_COMING_SOON },
]

const ITEM_SEEDS: readonly ItemSeed[] = [
  { id: "text", label: "文本", description: "用这个节点续写文字", sources: null, implemented: true },
  { id: "image", label: "图片", description: "把这个节点当作生图输入", sources: null, implemented: true },
  { id: "video", label: "视频", description: "把这个节点当作生视频输入", sources: null, implemented: true },
  { id: "video-edit", label: "视频编辑", description: "剪辑与拼接已生成的视频", sources: ["video"], implemented: false, stage: "Beta" },
  { id: "director", label: "导演台", description: "在时间线上编排镜头", sources: null, implemented: false, stage: "NEW" },
  { id: "frame-read", label: "逐帧拉片", description: "把视频拆成逐帧素材", sources: ["video"], implemented: false, stage: "SD 2.5" },
  { id: "audio", label: "音频", description: "生成配音或音效", sources: null, implemented: false },
  { id: "script", label: "脚本", description: "拆分并展开结构化分镜", sources: null, implemented: true, submenu: SCRIPT_SUBMENU },
  { id: "reference", label: "参考节点", description: "把这个节点存为可复用参考", sources: null, implemented: false },
]

const CREATABLE: Readonly<Record<ConnectorMenuItemId, ConnectorMenuCreatableKind | null>> = {
  text: "text",
  image: "image",
  video: "video",
  "video-edit": null,
  director: null,
  "frame-read": null,
  audio: null,
  script: "script",
  reference: null,
}

/** The node kind an item creates, or `null` when the item is not wired yet. */
export function connectorMenuTargetKind(
  id: ConnectorMenuItemId
): ConnectorMenuCreatableKind | null {
  return CREATABLE[id]
}

function toItem(seed: ItemSeed, sourceKind: CanvasDataNodeKind): ConnectorMenuItem {
  const sourceAllowed = seed.sources === null || seed.sources.includes(sourceKind)
  const available = seed.implemented && sourceAllowed
  const badge = seed.stage ?? (available ? undefined : CONNECTOR_MENU_COMING_SOON)

  return {
    id: seed.id,
    label: seed.label,
    description: seed.description,
    available,
    ...(badge ? { badge } : {}),
    ...(seed.submenu ? { submenu: seed.submenu } : {}),
  }
}

export function buildConnectorMenuItems(sourceKind: CanvasDataNodeKind): ConnectorMenuItem[] {
  return ITEM_SEEDS.map((seed) => toItem(seed, sourceKind))
}

export type ConnectorMenuPosition = {
  readonly x: number
  readonly y: number
  /** Which side of the drop point the menu opens toward. */
  readonly side: "right" | "left"
}

/**
 * Places the menu beside the drop point, vertically centred on it.
 *
 * The connector line ends where the pointer was released, so the menu has to
 * start there to read as the continuation of that gesture. It flips to the left
 * of the pointer only when the right side has no room, and the vertical centre
 * is clamped so a drop near an edge still shows the whole menu.
 */
export function clampConnectorMenuPosition(input: {
  readonly x: number
  readonly y: number
  readonly menuWidth: number
  readonly menuHeight: number
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly margin: number
  readonly gap: number
}): ConnectorMenuPosition {
  const { x, y, menuWidth, menuHeight, viewportWidth, viewportHeight, margin, gap } = input

  const fitsRight = x + gap + menuWidth + margin <= viewportWidth
  const side: ConnectorMenuPosition["side"] = fitsRight ? "right" : "left"
  const rawX = fitsRight ? x + gap : x - gap - menuWidth
  const maxX = Math.max(margin, viewportWidth - menuWidth - margin)
  const maxY = Math.max(margin, viewportHeight - menuHeight / 2 - margin)

  return {
    x: Math.max(margin, Math.min(rawX, maxX)),
    y: Math.max(margin + menuHeight / 2, Math.min(y, maxY)),
    side,
  }
}
