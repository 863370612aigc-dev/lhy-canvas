import { describe, expect, it } from "vitest"

import { sliceMetadataSchema, type SliceCandidate } from "./schema"
import {
  buildSliceMetadata,
  mergeSliceResultHolderIds,
  needsTransparentCutout,
  requiresCutoutService,
  sliceVersionPrompt,
  type SliceExportSource,
} from "./export-plan"

const candidate = (overrides: Partial<SliceCandidate> = {}): SliceCandidate => ({
  id: "candidate-1",
  name: "logo",
  assetType: "logo",
  cropMode: "rectangle",
  confidence: 1,
  recommended: true,
  x: 10,
  y: 20,
  width: 30,
  height: 40,
  ...overrides,
})

const source: SliceExportSource = {
  sessionId: "slice-session-1",
  sourceHolderId: "shape:holder",
  sourceImageId: "shape:image",
  sourceVersionId: "version-1",
  sourceWidth: 800,
  sourceHeight: 600,
  mode: "automatic",
}

const createdAt = "2026-08-30T10:00:00.000Z"

describe("slice metadata", () => {
  it("produces provenance the stored schema accepts", () => {
    const metadata = buildSliceMetadata({ source, candidate: candidate(), createdAt })
    expect(sliceMetadataSchema.safeParse(metadata).success).toBe(true)
  })

  it("carries the candidate rect through as the source rect", () => {
    const metadata = buildSliceMetadata({
      source,
      candidate: candidate({ x: 5, y: 6, width: 7, height: 8 }),
      createdAt,
    })
    expect(metadata.sourceRect).toEqual({ x: 5, y: 6, width: 7, height: 8 })
    expect(metadata.sourceImageSize).toEqual({ width: 800, height: 600 })
  })

  it("falls back to a manual mode when the session never announced one", () => {
    // The stored schema requires a mode, and a session with none was driven
    // by hand rather than by detection.
    const metadata = buildSliceMetadata({
      source: { ...source, mode: undefined },
      candidate: candidate(),
      createdAt,
    })
    expect(metadata.mode).toBe("manual")
    expect(sliceMetadataSchema.safeParse(metadata).success).toBe(true)
  })

  it("stamps identical provenance for the holder and the image of one slice", () => {
    // Both shapes are written from this one value, so they cannot disagree.
    const first = buildSliceMetadata({ source, candidate: candidate(), createdAt })
    const second = buildSliceMetadata({ source, candidate: candidate(), createdAt })
    expect(first).toEqual(second)
  })

  it("keeps an absent source version absent rather than inventing one", () => {
    const metadata = buildSliceMetadata({
      source: { ...source, sourceVersionId: undefined },
      candidate: candidate(),
      createdAt,
    })
    expect(metadata.sourceVersionId).toBeUndefined()
    expect(sliceMetadataSchema.safeParse(metadata).success).toBe(true)
  })
})

describe("slice result holder ids", () => {
  it("never orphans an earlier run's results", () => {
    expect(mergeSliceResultHolderIds(["shape:a", "shape:b"], ["shape:c"])).toEqual([
      "shape:a",
      "shape:b",
      "shape:c",
    ])
  })

  it("de-duplicates a holder that both runs produced", () => {
    expect(mergeSliceResultHolderIds(["shape:a"], ["shape:a", "shape:b"])).toEqual([
      "shape:a",
      "shape:b",
    ])
  })

  it("keeps the oldest results first", () => {
    expect(mergeSliceResultHolderIds(["shape:old"], ["shape:new"])[0]).toBe("shape:old")
  })

  it("handles a first run with nothing recorded yet", () => {
    expect(mergeSliceResultHolderIds([], ["shape:a"])).toEqual(["shape:a"])
  })
})

describe("cutout service", () => {
  it("starts only when a slice actually asked for a transparent background", () => {
    expect(requiresCutoutService([candidate(), candidate({ id: "b" })])).toBe(false)
    expect(
      requiresCutoutService([candidate(), candidate({ id: "b", cropMode: "transparent" })])
    ).toBe(true)
  })

  it("stays idle for an empty selection", () => {
    expect(requiresCutoutService([])).toBe(false)
  })

  it("picks out exactly the transparent slices", () => {
    expect(needsTransparentCutout(candidate({ cropMode: "transparent" }))).toBe(true)
    expect(needsTransparentCutout(candidate({ cropMode: "rectangle" }))).toBe(false)
  })
})

describe("slice version prompt", () => {
  it("names the slice it came from", () => {
    expect(sliceVersionPrompt(candidate({ name: "按钮" }))).toBe("切图：按钮")
  })
})
