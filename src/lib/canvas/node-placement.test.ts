import { describe, expect, it } from "vitest"
import { findNonOverlappingNodePlacement } from "./node-placement"

describe("findNonOverlappingNodePlacement", () => {
  it("keeps the requested position when it is clear", () => {
    expect(findNonOverlappingNodePlacement({
      desired: { x: 100, y: 80, w: 200, h: 120 },
      obstacles: [{ x: 500, y: 80, w: 200, h: 120 }],
    })).toEqual({ x: 100, y: 80, w: 200, h: 120 })
  })

  it("moves a colliding node to the right with a safety gap", () => {
    expect(findNonOverlappingNodePlacement({
      desired: { x: 100, y: 80, w: 200, h: 120 },
      obstacles: [{ x: 100, y: 80, w: 200, h: 120 }],
      margin: 40,
    })).toEqual({ x: 340, y: 80, w: 200, h: 120 })
  })

  it("can search to the left for connector-created nodes", () => {
    expect(findNonOverlappingNodePlacement({
      desired: { x: 100, y: 80, w: 200, h: 120 },
      obstacles: [{ x: 100, y: 80, w: 200, h: 120 }],
      margin: 40,
      direction: "left",
    })).toEqual({ x: -140, y: 80, w: 200, h: 120 })
  })
})
