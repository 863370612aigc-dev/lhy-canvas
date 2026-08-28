import { describe, expect, it } from "vitest"

import {
  boundedAutoFocusZoom,
  generationPanelScaleForZoom,
  generationPanelWidthForViewport,
  getDockedPanelRevealBounds,
  hasFloatingGenerationPanel,
  placeFloatingPanel,
} from "./floating-panel"

describe("placeFloatingPanel", () => {
  it("keeps the composer attached to every generative node selection", () => {
    expect(hasFloatingGenerationPanel("holder")).toBe(true)
    expect(hasFloatingGenerationPanel("text")).toBe(true)
    expect(hasFloatingGenerationPanel("video")).toBe(true)
    expect(hasFloatingGenerationPanel("image")).toBe(false)
    expect(hasFloatingGenerationPanel(undefined)).toBe(false)
  })

  it("keeps the docked composer useful without letting it dominate the canvas", () => {
    expect(generationPanelWidthForViewport(1600)).toBe(640)
    expect(generationPanelWidthForViewport(1200)).toBe(552)
    expect(generationPanelWidthForViewport(760)).toBe(400)
  })

  it("scales the docked composer with the camera while preserving a usable floor", () => {
    expect(generationPanelScaleForZoom(0.25)).toBe(0.42)
    expect(generationPanelScaleForZoom(0.5)).toBe(0.6)
    expect(generationPanelScaleForZoom(0.8)).toBe(0.96)
    expect(generationPanelScaleForZoom(1.4)).toBe(1)
  })

  it("focuses new nodes at a readable zoom without enlarging them beyond 100%", () => {
    expect(boundedAutoFocusZoom(0.31)).toBe(0.72)
    expect(boundedAutoFocusZoom(0.8)).toBe(0.8)
    expect(boundedAutoFocusZoom(1.95)).toBe(1)
  })
  it("places the composer below a node when the whole panel fits", () => {
    expect(placeFloatingPanel({
      bounds: { x: 400, y: 120, w: 360, h: 220 },
      viewport: { width: 1280, height: 900 },
      panel: { width: 683, height: 190 },
    })).toEqual({ x: 238.5, y: 354 })
  })

  it("keeps the composer below a node even when the bottom edge would clip", () => {
    expect(placeFloatingPanel({
      bounds: { x: 400, y: 560, w: 360, h: 220 },
      viewport: { width: 1280, height: 900 },
      panel: { width: 683, height: 190 },
    })).toEqual({ x: 238.5, y: 794 })
  })

  it("never flips a tall-node composer above its owning node", () => {
    expect(placeFloatingPanel({
      bounds: { x: 510, y: 62, w: 580, h: 775 },
      viewport: { width: 1600, height: 900 },
      panel: { width: 683, height: 190 },
    })).toEqual({ x: 458.5, y: 851 })
  })

  it("extends page bounds downward so a docked composer can be brought into view", () => {
    expect(getDockedPanelRevealBounds({
      bounds: { x: 20, y: 30, w: 420, h: 420 },
      zoom: 2,
      panelHeight: 190,
      gap: 14,
      safeBottom: 80,
    })).toEqual({ x: 20, y: 30, w: 420, h: 562 })
  })
})
