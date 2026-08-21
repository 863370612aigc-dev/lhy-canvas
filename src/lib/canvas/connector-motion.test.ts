import { describe, expect, it } from "vitest"

import { connectorAttraction, connectorHitTest } from "./connector-motion"

describe("connector attraction", () => {
  it("gently follows a nearby pointer without moving the hit target too far", () => {
    expect(connectorAttraction({ pointer: { x: 108, y: 96 }, anchor: { x: 100, y: 100 } })).toEqual({ x: 6, y: -3 })
    expect(connectorAttraction({ pointer: { x: 400, y: 400 }, anchor: { x: 100, y: 100 } })).toEqual({ x: 0, y: 0 })
  })

  it("stays still when reduced motion is requested", () => {
    expect(connectorAttraction({ pointer: { x: 108, y: 96 }, anchor: { x: 100, y: 100 }, reducedMotion: true }))
      .toEqual({ x: 0, y: 0 })
  })

  it("uses a stable, small hit area around the connector anchor", () => {
    expect(connectorHitTest({ pointer: { x: 112, y: 100 }, anchor: { x: 100, y: 100 } })).toBe(true)
    expect(connectorHitTest({ pointer: { x: 117, y: 100 }, anchor: { x: 100, y: 100 } })).toBe(false)
  })
})
