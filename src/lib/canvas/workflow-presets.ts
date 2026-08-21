import type { Bounds } from "./types"

export type WorkflowPreset = "text-to-video" | "image-to-prompt"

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
