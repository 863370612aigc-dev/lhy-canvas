/**
 * Contract for the canvas double-click "add node" menu.
 *
 * The menu structure is deliberately complete from day one: every planned node
 * kind is listed, and the ones the app cannot do yet are surfaced as disabled
 * with a badge rather than hidden. That keeps the menu's shape stable while the
 * node system is built out, instead of moving items around every release.
 */

export type AddNodeMenuItemId =
  | "text"
  | "image"
  | "video"
  | "audio"
  | "script"
  | "material"
  | "upload"
  | "history"

export type AddNodeMenuGroupId = "nodes" | "resources"

export type AddNodeMenuItem = {
  readonly id: AddNodeMenuItemId
  readonly label: string
  readonly description: string
  readonly available: boolean
  readonly badge?: string
}

export type AddNodeMenuGroup = {
  readonly id: AddNodeMenuGroupId
  readonly label: string
  readonly items: readonly AddNodeMenuItem[]
}

export const ADD_NODE_MENU_COMING_SOON = "即将上线"

/** Tools whose own double-click behaviour must not be hijacked. */
const MENU_TOOL_IDS = new Set(["select", "hand"])

type ItemSeed = {
  id: AddNodeMenuItemId
  label: string
  description: string
  available: boolean
}

const NODE_ITEMS: readonly ItemSeed[] = [
  { id: "text", label: "文本", description: "在画布上写文字", available: true },
  { id: "image", label: "图片", description: "创建生图节点", available: true },
  { id: "video", label: "视频", description: "创建生视频节点", available: true },
  { id: "audio", label: "音频", description: "语音与音效生成", available: false },
  { id: "script", label: "脚本", description: "拆分并展开结构化分镜", available: true },
  { id: "material", label: "素材库", description: "复用本地素材与风格", available: false },
]

const RESOURCE_ITEMS: readonly ItemSeed[] = [
  { id: "upload", label: "上传", description: "从本机导入图片", available: true },
  { id: "history", label: "从生成历史选择", description: "复用此前的生成结果", available: false },
]

function toItem(seed: ItemSeed): AddNodeMenuItem {
  return seed.available
    ? { id: seed.id, label: seed.label, description: seed.description, available: true }
    : {
        id: seed.id,
        label: seed.label,
        description: seed.description,
        available: false,
        badge: ADD_NODE_MENU_COMING_SOON,
      }
}

export function buildAddNodeMenuGroups(): AddNodeMenuGroup[] {
  return [
    { id: "nodes", label: "添加节点", items: NODE_ITEMS.map(toItem) },
    { id: "resources", label: "添加资源", items: RESOURCE_ITEMS.map(toItem) },
  ]
}

export function shouldOpenAddNodeMenu(input: {
  readonly toolId: string
  readonly hasShapeAtPoint: boolean
  readonly isEditing: boolean
}): boolean {
  if (input.hasShapeAtPoint || input.isEditing) return false
  return MENU_TOOL_IDS.has(input.toolId)
}

export function clampAddNodeMenuPosition(input: {
  readonly x: number
  readonly y: number
  readonly menuWidth: number
  readonly menuHeight: number
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly margin: number
}): { x: number; y: number } {
  const maxX = input.viewportWidth - input.menuWidth - input.margin
  const maxY = input.viewportHeight - input.menuHeight - input.margin
  return {
    x: Math.max(input.margin, Math.min(input.x, maxX)),
    y: Math.max(input.margin, Math.min(input.y, maxY)),
  }
}
