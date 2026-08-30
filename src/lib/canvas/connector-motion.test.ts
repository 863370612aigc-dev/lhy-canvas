import { describe, expect, it } from "vitest"

import {
  CONNECTOR_ATTRACTION_LIMIT,
  CONNECTOR_ATTRACTION_RADIUS,
  connectorAttraction,
  connectorHitTest,
} from "./connector-motion"

const anchor = { x: 100, y: 100 }
const pullAt = (distance: number) =>
  Math.hypot(
    ...Object.values(connectorAttraction({ pointer: { x: 100 + distance, y: 100 }, anchor }))
  )

describe("connector attraction", () => {
  it("leans the port toward a nearby pointer", () => {
    const offset = connectorAttraction({ pointer: { x: 120, y: 100 }, anchor })
    expect(offset.x).toBeGreaterThan(0)
    expect(offset.y).toBe(0)
  })

  it("follows the pointer's direction", () => {
    const offset = connectorAttraction({ pointer: { x: 80, y: 120 }, anchor })
    expect(offset.x).toBeLessThan(0)
    expect(offset.y).toBeGreaterThan(0)
  })

  it("reaches exactly zero at the edge of its radius", () => {
    // The old rule cut off mid-pull, so the port snapped back as the pointer
    // crossed the boundary. Zero at the edge is what removes that step.
    expect(pullAt(CONNECTOR_ATTRACTION_RADIUS)).toBe(0)
    expect(pullAt(CONNECTOR_ATTRACTION_RADIUS + 1)).toBe(0)
    expect(pullAt(CONNECTOR_ATTRACTION_RADIUS - 1)).toBeLessThan(0.2)
  })

  it("eases rather than stepping, all the way across the radius", () => {
    // No single pixel of pointer movement may move the port more than a
    // fraction of a pixel; a jump is what reads as jitter.
    let previous = pullAt(0)
    for (let distance = 1; distance <= CONNECTOR_ATTRACTION_RADIUS + 4; distance += 1) {
      const current = pullAt(distance)
      expect(Math.abs(current - previous)).toBeLessThan(0.6)
      previous = current
    }
  })

  it("never travels further than its limit", () => {
    for (let distance = 0; distance <= CONNECTOR_ATTRACTION_RADIUS; distance += 1) {
      expect(pullAt(distance)).toBeLessThanOrEqual(CONNECTOR_ATTRACTION_LIMIT)
    }
  })

  it("stays put when the pointer is exactly on the anchor", () => {
    // There is no direction to lean in, and dividing by the distance would
    // produce NaN.
    expect(connectorAttraction({ pointer: anchor, anchor })).toEqual({ x: 0, y: 0 })
  })

  it("pulls hardest somewhere between the anchor and the edge", () => {
    // Not at the anchor (nothing to lean toward) and not at the edge (fading
    // out), so the peak has to sit in the middle.
    const samples = Array.from({ length: CONNECTOR_ATTRACTION_RADIUS }, (_, d) => pullAt(d))
    const peak = samples.indexOf(Math.max(...samples))
    expect(peak).toBeGreaterThan(0)
    expect(peak).toBeLessThan(CONNECTOR_ATTRACTION_RADIUS - 1)
  })

  it("stays still when reduced motion is requested", () => {
    expect(
      connectorAttraction({ pointer: { x: 120, y: 100 }, anchor, reducedMotion: true })
    ).toEqual({ x: 0, y: 0 })
  })

  it("honours a caller-supplied radius", () => {
    expect(
      connectorAttraction({ pointer: { x: 130, y: 100 }, anchor, radius: 20 })
    ).toEqual({ x: 0, y: 0 })
  })
})

describe("connector hit testing", () => {
  it("keeps a stable, small hit area around the anchor", () => {
    // The pull radius grew; the clickable area deliberately did not, so a
    // nearby pointer leans the port without also arming a drag.
    expect(connectorHitTest({ pointer: { x: 112, y: 100 }, anchor })).toBe(true)
    expect(connectorHitTest({ pointer: { x: 117, y: 100 }, anchor })).toBe(false)
    expect(CONNECTOR_ATTRACTION_RADIUS).toBeGreaterThan(16)
  })
})
