import { describe, expect, it } from "vitest"

import {
  getWorkflowPresetPlacement,
  getWorkflowPresetSpec,
  resolveWorkflowPresetLink,
} from "./workflow-presets"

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

describe("workflow preset link direction", () => {
  it("feeds the existing text node into the created video node", () => {
    const link = resolveWorkflowPresetLink("text-to-video", {
      existingNodeId: "text-1",
      createdNodeId: "video-1",
    })

    expect(link).toEqual({ sourceNodeId: "text-1", targetNodeId: "video-1" })
  })

  it("feeds the created image node into the existing text node", () => {
    // Reverse prompting runs image → text, the opposite direction from
    // text-to-video. Wiring it the same way would produce a text node that
    // feeds itself an empty prompt.
    const link = resolveWorkflowPresetLink("image-to-prompt", {
      existingNodeId: "text-1",
      createdNodeId: "image-1",
    })

    expect(link).toEqual({ sourceNodeId: "image-1", targetNodeId: "text-1" })
  })

  it("never links a node to itself", () => {
    for (const preset of ["text-to-video", "image-to-prompt"] as const) {
      const link = resolveWorkflowPresetLink(preset, {
        existingNodeId: "node-a",
        createdNodeId: "node-b",
      })
      expect(link.sourceNodeId).not.toBe(link.targetNodeId)
    }
  })
})

describe("workflow preset spec", () => {
  it("creates a video node to the right for text-to-video", () => {
    expect(getWorkflowPresetSpec("text-to-video")).toEqual({
      createdNodeKind: "video-node",
      creationMode: "text-to-video-preset",
      placementDirection: "right",
      placementMargin: 64,
      focus: "created",
    })
  })

  it("creates an image node to the left for image-to-prompt", () => {
    expect(getWorkflowPresetSpec("image-to-prompt")).toEqual({
      createdNodeKind: "image-holder",
      creationMode: "image-to-prompt-preset",
      placementDirection: "left",
      placementMargin: 64,
      focus: "existing",
    })
  })

  it("focuses whichever node the user will type into next", () => {
    // text-to-video: the new video node carries the prompt composer.
    // image-to-prompt: the existing text node receives the reverse prompt.
    expect(getWorkflowPresetSpec("text-to-video").focus).toBe("created")
    expect(getWorkflowPresetSpec("image-to-prompt").focus).toBe("existing")
  })
})
