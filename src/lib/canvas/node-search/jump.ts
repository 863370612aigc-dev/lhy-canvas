export type JumpBounds = {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export type SearchJump = {
  /** Page coordinates the viewport should centre on. */
  readonly center: { readonly x: number; readonly y: number }
  readonly zoom: number
  /** True when the zoom had to change to fit the node. */
  readonly zoomed: boolean
}

/** Never zoom past these, whatever the node's size. */
export const SEARCH_JUMP_MIN_ZOOM = 0.05
export const SEARCH_JUMP_MAX_ZOOM = 1

/** Fraction of the viewport the node should leave free around itself. */
export const SEARCH_JUMP_PADDING = 0.12

/**
 * Where the camera goes when a search result is chosen.
 *
 * The rule that matters is that the zoom is left alone. Someone searching has
 * a mental picture of the canvas at the scale they were working at; snapping
 * to "fit this node" throws that away and they arrive somewhere they have to
 * re-orient in. So the camera pans, and only zooms *out* when the node cannot
 * fit at the current scale — and even then only as far as it needs to.
 *
 * It never zooms in. A small node arrived at at the user's own zoom is still
 * findable — it is centred and selected — while a jump that magnified it would
 * hide everything around it, which is the context that makes it recognisable.
 */
export function resolveSearchJump(input: {
  readonly bounds: JumpBounds
  readonly viewport: { readonly w: number; readonly h: number }
  readonly zoom: number
}): SearchJump {
  const center = {
    x: input.bounds.x + input.bounds.w / 2,
    y: input.bounds.y + input.bounds.h / 2,
  }
  const current = Number.isFinite(input.zoom) && input.zoom > 0 ? input.zoom : 1

  const usableWidth = input.viewport.w * (1 - SEARCH_JUMP_PADDING)
  const usableHeight = input.viewport.h * (1 - SEARCH_JUMP_PADDING)
  const fitsWidth = input.bounds.w <= 0 || usableWidth <= 0 || input.bounds.w * current <= usableWidth
  const fitsHeight =
    input.bounds.h <= 0 || usableHeight <= 0 || input.bounds.h * current <= usableHeight

  if (fitsWidth && fitsHeight) {
    return { center, zoom: clampZoom(current), zoomed: false }
  }

  const needed = Math.min(
    input.bounds.w > 0 && usableWidth > 0 ? usableWidth / input.bounds.w : current,
    input.bounds.h > 0 && usableHeight > 0 ? usableHeight / input.bounds.h : current
  )
  const zoom = clampZoom(Math.min(current, needed))
  return { center, zoom, zoomed: zoom !== clampZoom(current) }
}

function clampZoom(zoom: number) {
  return Math.min(SEARCH_JUMP_MAX_ZOOM, Math.max(SEARCH_JUMP_MIN_ZOOM, zoom))
}
