import { describe, expect, it } from "vitest"

import { getCanvasSizeBarPosition } from "./size-bar-position"

describe("getCanvasSizeBarPosition", () => {
  it("places the badge to the right when the viewport has room", () => {
    expect(getCanvasSizeBarPosition(
      { x: 300, y: 180, w: 240, h: 180 },
      { width: 1280, height: 720 }
    )).toEqual({ x: 552, y: 248 })
  })

  it("moves the badge to the left on a narrow viewport", () => {
    expect(getCanvasSizeBarPosition(
      { x: 218, y: 431, w: 104, h: 60 },
      { width: 375, height: 812 }
    )).toEqual({ x: 86, y: 439 })
  })

  it("falls back above the node and clamps to the viewport", () => {
    expect(getCanvasSizeBarPosition(
      { x: 80, y: 120, w: 180, h: 80 },
      { width: 280, height: 320 }
    )).toEqual({ x: 110, y: 64 })
  })

  it("keeps the badge visible when the selected node is beyond the viewport edge", () => {
    expect(getCanvasSizeBarPosition(
      { x: 454, y: 273, w: 228, h: 120 },
      { width: 375, height: 812 }
    )).toEqual({ x: 239, y: 217 })
  })

  it("uses the narrowed canvas width when the Agent rail is open", () => {
    expect(getCanvasSizeBarPosition(
      { x: 710, y: 240, w: 120, h: 90 },
      { width: 880, height: 720 }
    )).toEqual({ x: 578, y: 263 })
  })
})
