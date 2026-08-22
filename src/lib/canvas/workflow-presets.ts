import type { Bounds } from "./types"

export type WorkflowPreset = "text-to-video" | "image-to-prompt"

export type WorkflowPresetSpec = {
  readonly createdNodeKind: "video-node" | "image-holder"
  readonly creationMode: string
  readonly placementDirection: "left" | "right" | "below"
  readonly placementMargin: number
  /** Which node the user types into next, and therefore gets focus. */
  readonly focus: "created" | "existing"
}

const WORKFLOW_PRESET_SPECS: Record<WorkflowPreset, WorkflowPresetSpec> = {
  "text-to-video": {
    createdNodeKind: "video-node",
    creationMode: "text-to-video-preset",
    placementDirection: "right",
    placementMargin: 64,
    focus: "created",
  },
  "image-to-prompt": {
    createdNodeKind: "image-holder",
    creationMode: "image-to-prompt-preset",
    placementDirection: "left",
    placementMargin: 64,
    focus: "existing",
  },
}

export function getWorkflowPresetSpec(preset: WorkflowPreset): WorkflowPresetSpec {
  return WORKFLOW_PRESET_SPECS[preset]
}

export type WorkflowPresetNodes = {
  /** The node the user acted on; always a text node today. */
  readonly existingNodeId: string
  readonly createdNodeId: string
}

export type WorkflowPresetLink = {
  readonly sourceNodeId: string
  readonly targetNodeId: string
}

/**
 * Which way the new data link runs.
 *
 * The two presets run in opposite directions: text-to-video feeds the existing
 * text into the new video node, while image-to-prompt feeds the new image back
 * into the existing text node. Wiring reverse prompting the same way as
 * text-to-video would leave the text node feeding itself an empty prompt.
 */
export function resolveWorkflowPresetLink(
  preset: WorkflowPreset,
  nodes: WorkflowPresetNodes
): WorkflowPresetLink {
  return preset === "text-to-video"
    ? { sourceNodeId: nodes.existingNodeId, targetNodeId: nodes.createdNodeId }
    : { sourceNodeId: nodes.createdNodeId, targetNodeId: nodes.existingNodeId }
}

export function getWorkflowPresetPlacement(
  preset: WorkflowPreset,
  textBounds: Bounds
) {
  const gap = 96
  if (preset === "text-to-video") {
    const target: Bounds = {
      x: textBounds.x + textBounds.w + gap,
      y: textBounds.y + textBounds.h / 2 - 160,
      w: 540,
      h: 320,
    }
    return { source: textBounds, target }
  }

  const source: Bounds = {
    x: textBounds.x - gap - 420,
    y: textBounds.y + textBounds.h / 2 - 210,
    w: 420,
    h: 420,
  }
  return { source, target: textBounds }
}
