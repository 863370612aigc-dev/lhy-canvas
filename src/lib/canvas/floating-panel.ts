import type { Bounds } from "./types"

const GENERATION_PANEL_MIN_SCALE = 0.42
const GENERATION_PANEL_ZOOM_AMPLIFICATION = 1.2

export function hasFloatingGenerationPanel(kind?: string): boolean {
  return kind === "holder" || kind === "text" || kind === "video"
}

export function generationPanelScaleForZoom(zoom: number): number {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  const scaled = Math.min(1, Math.max(
    GENERATION_PANEL_MIN_SCALE,
    safeZoom * GENERATION_PANEL_ZOOM_AMPLIFICATION
  ))
  return Math.round(scaled * 100) / 100
}

export function generationPanelWidthForViewport(viewportWidth: number): number {
  const safeWidth = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1024
  return Math.min(640, Math.max(400, Math.round(safeWidth * 0.46)))
}

export function boundedAutoFocusZoom(currentZoom: number): number {
  const safeZoom = Number.isFinite(currentZoom) && currentZoom > 0 ? currentZoom : 1
  return Math.min(1, Math.max(0.72, safeZoom))
}

export function getDockedPanelRevealBounds({
  bounds,
  zoom,
  panelHeight,
  gap,
  safeBottom = 0,
}: {
  readonly bounds: Bounds
  readonly zoom: number
  readonly panelHeight: number
  readonly gap: number
  readonly safeBottom?: number
}): Bounds {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  return {
    ...bounds,
    h: bounds.h + (panelHeight + gap + safeBottom) / safeZoom,
  }
}

export function placeFloatingPanel({
  bounds,
  viewport,
  panel,
  margin = 16,
  gap = 14,
}: {
  bounds: Bounds
  viewport: { width: number; height: number }
  panel: { width: number; height: number }
  margin?: number
  gap?: number
}) {
  const maxX = Math.max(margin, viewport.width - panel.width - margin)
  const preferredX = bounds.x + bounds.w / 2 - panel.width / 2
  const x = Math.min(Math.max(margin, preferredX), maxX)

  const belowY = bounds.y + bounds.h + gap
  const y = Math.max(margin, belowY)

  return { x, y }
}
