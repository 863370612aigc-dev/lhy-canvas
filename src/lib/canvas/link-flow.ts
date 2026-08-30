import type { CanvasDataType } from "./data-graph"

export type CanvasLinkState = "fresh" | "stale" | "missing"

/**
 * How fast the light travels, in canvas pixels per second.
 *
 * Paths are drawn with `pathLength="100"`, so an animation expressed in path
 * units runs at a constant *fraction* per second — which means the light
 * crawls along a short link and races along a long one. Deriving the duration
 * from the real length is what keeps every link looking like the same
 * substance moving at the same speed.
 */
export const LINK_FLOW_SPEED = 320

/** Bounds on the duration, so neither extreme becomes distracting. */
export const LINK_FLOW_MIN_DURATION = 1.1
export const LINK_FLOW_MAX_DURATION = 3.4

/** The lit share of the path, as a fraction. The rest is the dark gap. */
export const LINK_FLOW_BAND = 0.46

/** Spacing between the staggered starts of neighbouring links. */
export const LINK_FLOW_STAGGER = 0.17
const LINK_FLOW_STAGGER_CYCLE = 7

export type LinkFlow = {
  /** False when the light should not move at all. */
  readonly animated: boolean
  readonly durationSeconds: number
  /** Negative, so a link starts mid-sweep instead of all links firing together. */
  readonly delaySeconds: number
  /** `stroke-dasharray` in path units, against `pathLength="100"`. */
  readonly dashArray: string
  /** Opacity multiplier for the whole flow stack. */
  readonly intensity: number
}

/**
 * Straight-line distance plus an allowance for the curve.
 *
 * The link is a cubic bezier whose control points push out horizontally, so
 * its arc is always longer than the chord. An exact arc length would need
 * sampling; for choosing a duration, a fixed allowance is close enough and
 * costs nothing per frame.
 */
export function approximateLinkLength(
  source: { readonly x: number; readonly y: number },
  target: { readonly x: number; readonly y: number }
): number {
  const dx = target.x - source.x
  const dy = target.y - source.y
  const chord = Math.hypot(dx, dy)
  // A link that doubles back curves far more than one that runs straight out.
  const backtrack = dx < 0 ? Math.abs(dx) * 0.9 : 0
  return chord + backtrack
}

/**
 * The flow for one link.
 *
 * A link whose upstream is stale or missing does not animate: the light means
 * "data is moving through here", and showing it on a broken edge would state
 * something untrue. Those links keep the dim static stroke instead.
 */
export function resolveLinkFlow(input: {
  readonly length: number
  readonly index?: number
  readonly state?: CanvasLinkState
  readonly dataType?: CanvasDataType
  readonly reducedMotion?: boolean
  readonly selected?: boolean
}): LinkFlow {
  const flowing = (input.state ?? "fresh") === "fresh"
  const animated = flowing && !input.reducedMotion

  const raw = Math.max(0, input.length) / LINK_FLOW_SPEED
  const durationSeconds = Number(
    Math.min(LINK_FLOW_MAX_DURATION, Math.max(LINK_FLOW_MIN_DURATION, raw)).toFixed(3)
  )

  const lit = Math.round(LINK_FLOW_BAND * 100)
  const index = Math.max(0, Math.trunc(input.index ?? 0))

  return {
    animated,
    durationSeconds,
    delaySeconds: animated
      ? -Number(((index % LINK_FLOW_STAGGER_CYCLE) * LINK_FLOW_STAGGER).toFixed(3))
      : 0,
    dashArray: `${lit} ${100 - lit}`,
    intensity: flowing ? (input.selected ? 1 : 0.72) : 0.34,
  }
}
