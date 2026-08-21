import { describe, expect, it } from "vitest"

import { getWorkflowPresetPlacement } from "./workflow-presets"

describe("workflow preset placement", () => {
  const textBounds = { x: 400, y: 300, w: 380, h: 360 }

  it("places a text-to-video target to the right of the source", () => {
    const placement = getWorkflowPresetPlacement("text-to-video", textBounds)
    expect(placement.target.x).toBeGreaterThan(textBounds.x + textBounds.w)
    expect(placement.target).toMatchObject({ w: 540, h: 320 })
  })

  it("places an image source to the left of the reverse-prompt text target", () => {
    const placement = getWorkflowPresetPlacement("image-to-prompt", textBounds)
    expect(placement.source.x + placement.source.w).toBeLessThan(textBounds.x)
    expect(placement.source).toMatchObject({ w: 420, h: 420 })
  })
})
