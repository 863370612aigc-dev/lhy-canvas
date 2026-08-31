import { describe, expect, it } from "vitest"

import {
  SEARCH_JUMP_MAX_ZOOM,
  SEARCH_JUMP_MIN_ZOOM,
  resolveSearchJump,
} from "./jump"

const viewport = { w: 1200, h: 800 }

const jump = (bounds: { x: number; y: number; w: number; h: number }, zoom = 1) =>
  resolveSearchJump({ bounds, viewport, zoom })

describe("where the camera lands", () => {
  it("centres on the node", () => {
    expect(jump({ x: 100, y: 200, w: 400, h: 300 }).center).toEqual({ x: 300, y: 350 })
  })

  it("handles a node with no size", () => {
    expect(jump({ x: 50, y: 50, w: 0, h: 0 }).center).toEqual({ x: 50, y: 50 })
  })
})

describe("what happens to the zoom", () => {
  it("leaves the zoom alone when the node already fits", () => {
    // Someone searching has a mental picture of the canvas at the scale they
    // were working at; snapping to "fit this node" throws that away.
    const result = jump({ x: 0, y: 0, w: 400, h: 300 }, 0.5)
    expect(result.zoom).toBe(0.5)
    expect(result.zoomed).toBe(false)
  })

  it("never zooms in on a small node", () => {
    // Magnifying it would hide the surroundings that make it recognisable.
    const result = jump({ x: 0, y: 0, w: 20, h: 20 }, 0.25)
    expect(result.zoom).toBe(0.25)
    expect(result.zoomed).toBe(false)
  })

  it("zooms out just enough when the node is too wide to fit", () => {
    const result = jump({ x: 0, y: 0, w: 4000, h: 100 }, 1)
    expect(result.zoomed).toBe(true)
    expect(result.zoom).toBeLessThan(1)
    // It fits afterwards, with room to spare.
    expect(4000 * result.zoom).toBeLessThanOrEqual(viewport.w)
  })

  it("uses whichever axis is tighter", () => {
    const wide = jump({ x: 0, y: 0, w: 6000, h: 100 }, 1)
    const tall = jump({ x: 0, y: 0, w: 100, h: 6000 }, 1)
    expect(tall.zoom).toBeLessThan(wide.zoom)
  })

  it("stops at the zoom floor rather than going to zero", () => {
    const result = jump({ x: 0, y: 0, w: 10_000_000, h: 10_000_000 }, 1)
    expect(result.zoom).toBe(SEARCH_JUMP_MIN_ZOOM)
  })

  it("never returns a zoom above the ceiling", () => {
    expect(jump({ x: 0, y: 0, w: 10, h: 10 }, 8).zoom).toBe(SEARCH_JUMP_MAX_ZOOM)
  })

  it("recovers from a nonsense current zoom instead of dividing by it", () => {
    for (const zoom of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = jump({ x: 0, y: 0, w: 400, h: 300 }, zoom)
      expect(result.zoom).toBeGreaterThan(0)
      expect(Number.isFinite(result.zoom)).toBe(true)
    }
  })

  it("survives a viewport with no size, which is what a hidden canvas reports", () => {
    const result = resolveSearchJump({
      bounds: { x: 0, y: 0, w: 400, h: 300 },
      viewport: { w: 0, h: 0 },
      zoom: 1,
    })
    expect(result.zoom).toBe(1)
    expect(result.center).toEqual({ x: 200, y: 150 })
  })
})
