import { describe, expect, it } from "vitest"

import {
  LINK_FLOW_MAX_DURATION,
  LINK_FLOW_MIN_DURATION,
  LINK_FLOW_SPEED,
  approximateLinkLength,
  resolveLinkFlow,
} from "./link-flow"

describe("link length", () => {
  it("measures the straight run between two ports", () => {
    expect(approximateLinkLength({ x: 0, y: 0 }, { x: 300, y: 400 })).toBe(500)
  })

  it("allows for the extra arc when a link doubles back", () => {
    // The control points push out horizontally, so a link running right-to-left
    // bows well past its chord.
    const forward = approximateLinkLength({ x: 0, y: 0 }, { x: 400, y: 0 })
    const backward = approximateLinkLength({ x: 400, y: 0 }, { x: 0, y: 0 })
    expect(backward).toBeGreaterThan(forward)
  })

  it("handles two ports at the same point", () => {
    expect(approximateLinkLength({ x: 10, y: 10 }, { x: 10, y: 10 })).toBe(0)
  })
})

describe("link flow timing", () => {
  it("keeps the light moving at one speed whatever the link's length", () => {
    // Paths are normalised to pathLength=100, so a fixed duration would make
    // the light crawl on a short link and race on a long one.
    const short = resolveLinkFlow({ length: 600 })
    const long = resolveLinkFlow({ length: 900 })
    expect(short.durationSeconds).toBeCloseTo(600 / LINK_FLOW_SPEED, 2)
    expect(long.durationSeconds).toBeCloseTo(900 / LINK_FLOW_SPEED, 2)
    expect(long.durationSeconds).toBeGreaterThan(short.durationSeconds)
  })

  it("holds the duration inside a band at both extremes", () => {
    expect(resolveLinkFlow({ length: 4 }).durationSeconds).toBe(LINK_FLOW_MIN_DURATION)
    expect(resolveLinkFlow({ length: 40_000 }).durationSeconds).toBe(LINK_FLOW_MAX_DURATION)
  })

  it("never returns a duration of zero", () => {
    // A zero duration is an instantly-repeating animation, which reads as a
    // flicker rather than a flow.
    for (const length of [0, -50, Number.NaN ? 0 : 0]) {
      expect(resolveLinkFlow({ length }).durationSeconds).toBeGreaterThan(0)
    }
  })
})

describe("what the light means", () => {
  it("flows only where data actually reaches the node", () => {
    // The light says "data is moving through here". Running it on a stale or
    // missing edge would state something untrue.
    expect(resolveLinkFlow({ length: 400, state: "fresh" }).animated).toBe(true)
    expect(resolveLinkFlow({ length: 400, state: "stale" }).animated).toBe(false)
    expect(resolveLinkFlow({ length: 400, state: "missing" }).animated).toBe(false)
  })

  it("dims a link that is not carrying anything", () => {
    const fresh = resolveLinkFlow({ length: 400, state: "fresh" })
    const stale = resolveLinkFlow({ length: 400, state: "stale" })
    expect(stale.intensity).toBeLessThan(fresh.intensity)
  })

  it("brings the selected link forward", () => {
    const selected = resolveLinkFlow({ length: 400, selected: true })
    const other = resolveLinkFlow({ length: 400 })
    expect(selected.intensity).toBeGreaterThan(other.intensity)
  })

  it("stops entirely when reduced motion is requested", () => {
    const flow = resolveLinkFlow({ length: 400, reducedMotion: true })
    expect(flow.animated).toBe(false)
    expect(flow.delaySeconds).toBe(0)
  })
})

describe("staggering parallel links", () => {
  it("starts neighbouring links at different points in the sweep", () => {
    // Links firing in lockstep read as one mechanical pulse instead of
    // several independent flows.
    const delays = [0, 1, 2, 3].map((index) => resolveLinkFlow({ length: 400, index }).delaySeconds)
    expect(new Set(delays).size).toBe(delays.length)
  })

  it("offsets backwards so every link is already mid-sweep on first paint", () => {
    // A positive delay would leave the link dark until its turn came around.
    for (const index of [1, 2, 5]) {
      expect(resolveLinkFlow({ length: 400, index }).delaySeconds).toBeLessThan(0)
    }
  })

  it("cycles the stagger rather than growing it without bound", () => {
    const delays = Array.from(
      { length: 40 },
      (_, index) => resolveLinkFlow({ length: 400, index }).delaySeconds
    )
    expect(Math.min(...delays)).toBeGreaterThan(-2)
  })

  it("treats a missing or negative index as the first link", () => {
    expect(resolveLinkFlow({ length: 400 }).delaySeconds).toBe(-0)
    expect(resolveLinkFlow({ length: 400, index: -3 }).delaySeconds).toBe(-0)
  })
})

describe("the lit band", () => {
  it("fills a large share of the link rather than sending a dot along it", () => {
    // The whole point of the change: light that occupies the connection, not
    // a particle travelling it.
    const [lit, gap] = resolveLinkFlow({ length: 400 }).dashArray.split(" ").map(Number)
    expect(lit).toBeGreaterThan(30)
    expect(lit + gap).toBe(100)
  })

  it("uses the same band whatever the link's length", () => {
    // The dash is expressed against pathLength=100, so it scales with the
    // path instead of needing per-link arithmetic.
    expect(resolveLinkFlow({ length: 100 }).dashArray).toBe(
      resolveLinkFlow({ length: 5_000 }).dashArray
    )
  })
})
