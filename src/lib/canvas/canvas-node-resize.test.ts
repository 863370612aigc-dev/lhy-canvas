import { describe, expect, it } from "vitest"

import { resizeCanvasNodeSize } from "./canvas-node-resize"

describe("resizeCanvasNodeSize", () => {
  it.each([
    { kind: "text" as const, initial: { width: 380, height: 360 }, delta: { x: 72, y: 36 }, expected: { width: 480, height: 410 } },
    { kind: "image" as const, initial: { width: 420, height: 280 }, delta: { x: 72, y: 36 }, expected: { width: 520, height: 330 } },
    { kind: "video" as const, initial: { width: 540, height: 320 }, delta: { x: 72, y: 36 }, expected: { width: 640, height: 370 } },
    { kind: "script" as const, initial: { width: 560, height: 640 }, delta: { x: 72, y: 36 }, expected: { width: 660, height: 690 } },
  ])("converts screen drag distance for $kind", ({ kind, initial, delta, expected }) => {
    expect(resizeCanvasNodeSize({ kind, initial, delta, zoom: 0.72 })).toEqual(expected)
  })

  it("rounds canvas dimensions after converting by zoom", () => {
    expect(resizeCanvasNodeSize({
      kind: "text",
      initial: { width: 200, height: 160 },
      delta: { x: 5, y: 4 },
      zoom: 2,
    })).toEqual({ width: 203, height: 162 })
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 0, -1])("uses a safe zoom for %s", (zoom) => {
    expect(resizeCanvasNodeSize({
      kind: "text",
      initial: { width: 200, height: 160 },
      delta: { x: 20, y: 10 },
      zoom,
    })).toEqual({ width: 220, height: 170 })
  })

  it.each([
    { kind: "text" as const, expected: { width: 160, height: 130 } },
    { kind: "image" as const, expected: { width: 240, height: 180 } },
    { kind: "video" as const, expected: { width: 320, height: 180 } },
    { kind: "script" as const, expected: { width: 360, height: 320 } },
  ])("keeps $kind above its minimum size", ({ kind, expected }) => {
    expect(resizeCanvasNodeSize({
      kind,
      initial: { width: 100, height: 100 },
      delta: { x: -200, y: -200 },
      zoom: 1,
    })).toEqual(expected)
  })
})
