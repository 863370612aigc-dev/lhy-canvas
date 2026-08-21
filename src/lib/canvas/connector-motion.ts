const ATTRACTION_RADIUS = 24
const ATTRACTION_LIMIT = 6
const ATTRACTION_STRENGTH = 0.75
const CONNECTOR_HIT_RADIUS = 16

export function connectorAttraction({
  pointer,
  anchor,
  reducedMotion = false,
}: {
  readonly pointer: { readonly x: number; readonly y: number }
  readonly anchor: { readonly x: number; readonly y: number }
  readonly reducedMotion?: boolean
}) {
  if (reducedMotion) return { x: 0, y: 0 }
  const dx = pointer.x - anchor.x
  const dy = pointer.y - anchor.y
  if (Math.hypot(dx, dy) > ATTRACTION_RADIUS) return { x: 0, y: 0 }

  const clamp = (value: number) =>
    Math.max(-ATTRACTION_LIMIT, Math.min(ATTRACTION_LIMIT, value * ATTRACTION_STRENGTH))
  return { x: clamp(dx), y: clamp(dy) }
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
