/** How far from the port the pointer is still felt. */
const ATTRACTION_RADIUS = 56
/** The furthest the port ever leaves its anchor. */
const ATTRACTION_LIMIT = 10
const ATTRACTION_STRENGTH = 0.55
const CONNECTOR_HIT_RADIUS = 16

/** Smooth on both ends, so nothing starts or stops abruptly. */
function smoothstep(t: number) {
  const clamped = Math.min(1, Math.max(0, t))
  return clamped * clamped * (3 - 2 * clamped)
}

/**
 * How far a connector port leans toward the pointer.
 *
 * The port used to move by a flat fraction of the distance, hard-capped, and
 * to stop dead at the edge of its radius — so it snapped into place on the way
 * in and snapped back on the way out. Both are discontinuities the eye reads
 * as jitter rather than as attraction.
 *
 * Now the pull grows with distance, saturates at the limit, and is multiplied
 * by a falloff that reaches exactly zero at the radius. The port therefore
 * eases away from its anchor as the pointer approaches and settles back
 * without a step, however fast the pointer crosses the boundary.
 */
export function connectorAttraction({
  pointer,
  anchor,
  reducedMotion = false,
  radius = ATTRACTION_RADIUS,
}: {
  readonly pointer: { readonly x: number; readonly y: number }
  readonly anchor: { readonly x: number; readonly y: number }
  readonly reducedMotion?: boolean
  readonly radius?: number
}) {
  if (reducedMotion) return { x: 0, y: 0 }

  const dx = pointer.x - anchor.x
  const dy = pointer.y - anchor.y
  const distance = Math.hypot(dx, dy)
  if (distance === 0 || distance >= radius) return { x: 0, y: 0 }

  // 1 at the anchor, 0 at the radius, easing at both ends.
  const falloff = 1 - smoothstep(distance / radius)
  const pull = Math.min(ATTRACTION_LIMIT, distance * ATTRACTION_STRENGTH) * falloff

  return {
    x: Number(((dx / distance) * pull).toFixed(3)),
    y: Number(((dy / distance) * pull).toFixed(3)),
  }
}

export function connectorHitTest({
  pointer,
  anchor,
  radius = CONNECTOR_HIT_RADIUS,
}: {
  readonly pointer: { readonly x: number; readonly y: number }
  readonly anchor: { readonly x: number; readonly y: number }
  readonly radius?: number
}): boolean {
  return Math.hypot(pointer.x - anchor.x, pointer.y - anchor.y) <= radius
}

export const CONNECTOR_ATTRACTION_RADIUS = ATTRACTION_RADIUS
export const CONNECTOR_ATTRACTION_LIMIT = ATTRACTION_LIMIT
