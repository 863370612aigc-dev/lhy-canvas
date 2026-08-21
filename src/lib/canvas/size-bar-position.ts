type ViewportBounds = Readonly<{
  x: number
  y: number
  w: number
  h: number
}>

type ViewportSize = Readonly<{
  width: number
  height: number
}>

const BAR_WIDTH = 120
const BAR_HEIGHT = 44
const BAR_GAP = 12
const VIEWPORT_MARGIN = 16
const DESKTOP_RIGHT_RAIL = 48

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

export function getCanvasSizeBarPosition(bounds: ViewportBounds, viewport: ViewportSize) {
  const rightLimit = viewport.width - VIEWPORT_MARGIN - DESKTOP_RIGHT_RAIL
  const centeredY = clamp(
    bounds.y + (bounds.h - BAR_HEIGHT) / 2,
    VIEWPORT_MARGIN,
    viewport.height - VIEWPORT_MARGIN - BAR_HEIGHT
  )
  const rightX = bounds.x + bounds.w + BAR_GAP
  if (rightX + BAR_WIDTH <= rightLimit) {
    return { x: Math.round(rightX), y: Math.round(centeredY) }
  }

  const leftX = bounds.x - BAR_GAP - BAR_WIDTH
  if (leftX >= VIEWPORT_MARGIN && leftX + BAR_WIDTH <= rightLimit) {
    return { x: Math.round(leftX), y: Math.round(centeredY) }
  }

  return {
    x: Math.round(clamp(
      bounds.x + (bounds.w - BAR_WIDTH) / 2,
      VIEWPORT_MARGIN,
      viewport.width - VIEWPORT_MARGIN - BAR_WIDTH
    )),
    y: Math.round(clamp(
      bounds.y - BAR_GAP - BAR_HEIGHT,
      VIEWPORT_MARGIN,
      viewport.height - VIEWPORT_MARGIN - BAR_HEIGHT
    )),
  }
}
