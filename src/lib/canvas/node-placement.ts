import type { Bounds } from "./types"
import { expandBounds, findClearPlacement, intersects } from "./geometry"

export function findNonOverlappingNodePlacement({
  desired,
  obstacles,
  margin = 40,
  direction = "right",
}: {
  desired: Bounds
  obstacles: readonly Bounds[]
  margin?: number
  direction?: "right" | "left" | "below"
}): Bounds {
  const safeMargin = Math.max(0, margin)
  const normalized = {
    x: desired.x,
    y: desired.y,
    w: Math.max(1, desired.w),
    h: Math.max(1, desired.h),
  }
  const collides = obstacles.some((obstacle) =>
    intersects(expandBounds(normalized, safeMargin / 2), obstacle)
  )
  if (!collides) return normalized

  const anchor = direction === "left"
    ? {
        x: normalized.x + normalized.w + safeMargin,
        y: normalized.y,
        w: 0,
        h: normalized.h,
      }
    : direction === "below"
      ? {
          x: normalized.x,
          y: normalized.y - safeMargin,
          w: normalized.w,
          h: 0,
        }
      : {
          x: normalized.x - safeMargin,
          y: normalized.y,
          w: 0,
          h: normalized.h,
        }

  return findClearPlacement({
    anchor,
    width: normalized.w,
    height: normalized.h,
    obstacles: [...obstacles],
    margin: safeMargin,
    direction,
  })
}
