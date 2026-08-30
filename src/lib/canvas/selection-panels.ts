import type { CanvasSelection } from "./types"

export type CanvasSelectionKind = CanvasSelection["kind"] | null

/**
 * Which pieces of floating UI a selection can show. Each flag answers one
 * question: may this selection kind display this panel at all?
 */
export type SelectionPanels = {
  /** Reference images pulled from the selected image node's upstream. */
  readonly imageReferences: boolean
  /** Reference images pulled from the selected video node's upstream. */
  readonly videoReferences: boolean
  /** The width/height bar docked to the node. */
  readonly sizeBar: boolean
  /** The docked prompt-and-generate panel. */
  readonly generationPanel: boolean
  /** The port menu opened from a node connector. */
  readonly connectorMenu: boolean
}

const NOTHING: SelectionPanels = {
  imageReferences: false,
  videoReferences: false,
  sizeBar: false,
  generationPanel: false,
  connectorMenu: false,
}

/**
 * What a given selection is allowed to show.
 *
 * This mirrors the render gates: the size bar renders for a holder or a video,
 * the generation panel for a holder, a video or a text node, and each panel
 * reads only its own reference list.
 *
 * Selection syncing used to clear this state branch by branch, each branch
 * hand-listing the subset it thought no longer applied — and the subsets
 * disagreed: the image branch left video references behind, the empty branch
 * left the size bar behind. Nothing surfaced, because the render gates happen
 * to hide the leftovers, which means correctness depended on two hand-kept
 * lists in different files agreeing. Deriving the clearing from the same
 * table the gates describe removes that coupling.
 */
export function resolveSelectionPanels(kind: CanvasSelectionKind): SelectionPanels {
  switch (kind) {
    case "holder":
      return {
        imageReferences: true,
        videoReferences: false,
        sizeBar: true,
        generationPanel: true,
        connectorMenu: true,
      }
    case "video":
      return {
        imageReferences: false,
        videoReferences: true,
        sizeBar: true,
        generationPanel: true,
        connectorMenu: true,
      }
    case "text":
      return { ...NOTHING, generationPanel: true, connectorMenu: true }
    case "image":
      return { ...NOTHING, connectorMenu: true }
    default:
      // "other", and nothing selected at all.
      return NOTHING
  }
}
