import { describe, expect, it } from "vitest"

import type { Bounds } from "./types"
import {
  ADDITIONAL_VERSION_GAP,
  ASUI_META_VERSION,
  VERSION_PLACEMENT_MARGIN,
  composeHolderMeta,
  resolveAdditionalVersionPlacement,
  resolveVersionPlacement,
  resolveViewportCenteredPlacement,
  resolveWritebackTarget,
} from "./generation-writeback"

const source: Bounds = { x: 0, y: 0, w: 100, h: 200 }

describe("writeback target", () => {
  it("places beside the source when it is still on the page", () => {
    expect(
      resolveWritebackTarget({
        sourceImageId: "shape:source",
        sourceHasBounds: true,
        annotationIds: ["shape:a1"],
      })
    ).toEqual({
      kind: "beside-source",
      sourceImageId: "shape:source",
      annotationIds: ["shape:a1"],
    })
  })

  it("falls back to the selected holder when the source id no longer has bounds", () => {
    // The original can be deleted while a generation is in flight; anchoring
    // to bounds that no longer exist would strand the result off-screen.
    expect(
      resolveWritebackTarget({
        sourceImageId: "shape:deleted",
        sourceHasBounds: false,
        selectedHolderId: "shape:holder",
      })
    ).toEqual({ kind: "into-holder", holderId: "shape:holder" })
  })

  it("centres in the viewport when there is neither a source nor a holder", () => {
    expect(resolveWritebackTarget({})).toEqual({ kind: "viewport-center" })
  })

  it("prefers the source over a selected holder", () => {
    expect(
      resolveWritebackTarget({
        sourceImageId: "shape:source",
        sourceHasBounds: true,
        selectedHolderId: "shape:holder",
      }).kind
    ).toBe("beside-source")
  })

  it("defaults annotation ids to an empty list rather than undefined", () => {
    expect(
      resolveWritebackTarget({ sourceImageId: "shape:source", sourceHasBounds: true })
    ).toEqual({
      kind: "beside-source",
      sourceImageId: "shape:source",
      annotationIds: [],
    })
  })
})

describe("version placement", () => {
  it("clears the source by the shared version margin", () => {
    const placement = resolveVersionPlacement({ anchor: source, obstacles: [] })
    expect(placement.x).toBe(source.x + source.w + VERSION_PLACEMENT_MARGIN)
    expect(placement.w).toBe(source.w)
    expect(placement.h).toBe(source.h)
  })

  it("does not overlap an obstacle sitting in the default slot", () => {
    const blocker: Bounds = {
      x: source.x + source.w + VERSION_PLACEMENT_MARGIN,
      y: source.y,
      w: source.w,
      h: source.h,
    }
    const placement = resolveVersionPlacement({ anchor: source, obstacles: [blocker] })
    const overlaps =
      placement.x < blocker.x + blocker.w &&
      placement.x + placement.w > blocker.x &&
      placement.y < blocker.y + blocker.h &&
      placement.y + placement.h > blocker.y
    expect(overlaps).toBe(false)
  })

  it("honours an explicit size over the anchor's own", () => {
    const placement = resolveVersionPlacement({
      anchor: source,
      obstacles: [],
      width: 640,
      height: 360,
    })
    expect(placement.w).toBe(640)
    expect(placement.h).toBe(360)
  })
})

describe("additional version placement", () => {
  it("steps each extra one full width plus the gap to the right", () => {
    const first = resolveAdditionalVersionPlacement({ base: source, index: 0 })
    const second = resolveAdditionalVersionPlacement({ base: source, index: 1 })
    expect(first.x).toBe(source.x + source.w + ADDITIONAL_VERSION_GAP)
    expect(second.x).toBe(source.x + (source.w + ADDITIONAL_VERSION_GAP) * 2)
  })

  it("keeps every extra on the base row at the base size", () => {
    const placement = resolveAdditionalVersionPlacement({ base: source, index: 3 })
    expect(placement.y).toBe(source.y)
    expect(placement.w).toBe(source.w)
    expect(placement.h).toBe(source.h)
  })

  it("never lands the first extra on top of the original", () => {
    const first = resolveAdditionalVersionPlacement({ base: source, index: 0 })
    expect(first.x).toBeGreaterThanOrEqual(source.x + source.w)
  })
})

describe("viewport centred placement", () => {
  const viewport: Bounds = { x: 0, y: 0, w: 1000, h: 800 }

  it("centres the result in the viewport", () => {
    const placement = resolveViewportCenteredPlacement({
      image: { width: 400, height: 400 },
      viewport,
    })
    expect(placement.x + placement.w / 2).toBe(viewport.x + viewport.w / 2)
    expect(placement.y + placement.h / 2).toBe(viewport.y + viewport.h / 2)
  })

  it("caps a large image to a share of the viewport instead of filling it", () => {
    const placement = resolveViewportCenteredPlacement({
      image: { width: 8000, height: 8000 },
      viewport,
    })
    expect(placement.w).toBe(400)
  })

  it("keeps a small image at its own size", () => {
    const placement = resolveViewportCenteredPlacement({
      image: { width: 120, height: 120 },
      viewport,
    })
    expect(placement.w).toBe(120)
  })

  it("preserves aspect ratio", () => {
    const placement = resolveViewportCenteredPlacement({
      image: { width: 400, height: 200 },
      viewport,
    })
    expect(placement.h / placement.w).toBeCloseTo(0.5)
  })

  it("survives a zero-width image without dividing by zero", () => {
    const placement = resolveViewportCenteredPlacement({
      image: { width: 0, height: 0 },
      viewport,
    })
    expect(Number.isFinite(placement.w)).toBe(true)
    expect(Number.isFinite(placement.h)).toBe(true)
  })

  it("clamps a very flat image to a clickable height", () => {
    const placement = resolveViewportCenteredPlacement({
      image: { width: 400, height: 1 },
      viewport,
    })
    expect(placement.h).toBe(120)
  })
})

describe("holder meta", () => {
  it("moves the latest shape id and version id together", () => {
    const meta = composeHolderMeta({
      existingMeta: { latestImageShapeId: "shape:old", latestVersionId: "v-old" },
      imageShapeId: "shape:new",
      versionId: "v-new",
    })
    expect(meta.latestImageShapeId).toBe("shape:new")
    expect(meta.latestVersionId).toBe("v-new")
  })

  it("stamps the node kind and meta contract version", () => {
    const meta = composeHolderMeta({ imageShapeId: "shape:a", versionId: "v1" })
    expect(meta).toMatchObject({
      kind: "image-holder",
      asuiNode: "image-holder",
      asuiMetaVersion: ASUI_META_VERSION,
    })
  })

  it("keeps unrelated existing meta", () => {
    const meta = composeHolderMeta({
      existingMeta: { canvasName: "图片画布", custom: 7 },
      imageShapeId: "shape:a",
      versionId: "v1",
    })
    expect(meta.canvasName).toBe("图片画布")
    expect(meta.custom).toBe(7)
  })

  it("records the run's prompt and model when the canvas started it", () => {
    const meta = composeHolderMeta({
      imageShapeId: "shape:a",
      versionId: "v1",
      generation: {
        modelId: "gemini-2.5-flash-image",
        prompt: "一只猫",
        resolvedPrompt: "一只猫，写实风格",
        imageGenerationSettings: { count: 2 },
      },
    })
    expect(meta).toMatchObject({
      modelId: "gemini-2.5-flash-image",
      prompt: "一只猫",
      resolvedPrompt: "一只猫，写实风格",
      imageGenerationSettings: { count: 2 },
    })
  })

  it("leaves an existing prompt and model alone for a result it did not originate", () => {
    // A Codex result arrives without the canvas's composer state; overwriting
    // here would blank the prompt the holder was generated from.
    const meta = composeHolderMeta({
      existingMeta: { prompt: "原始提示词", modelId: "原始模型" },
      imageShapeId: "shape:a",
      versionId: "v1",
    })
    expect(meta.prompt).toBe("原始提示词")
    expect(meta.modelId).toBe("原始模型")
  })

  it("does not mutate the meta it was given", () => {
    const existingMeta = { latestVersionId: "v-old" }
    composeHolderMeta({ existingMeta, imageShapeId: "shape:a", versionId: "v1" })
    expect(existingMeta.latestVersionId).toBe("v-old")
  })
})
