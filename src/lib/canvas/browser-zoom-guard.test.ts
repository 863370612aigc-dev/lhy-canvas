import { describe, expect, it, vi } from "vitest"

import { shouldBlockBrowserZoom, type BrowserZoomInput } from "./browser-zoom-guard"

describe("browser zoom guard", () => {
  it("blocks Ctrl or Command wheel while leaving ordinary canvas wheel events alone", () => {
    expect(shouldBlockBrowserZoom({ kind: "wheel", ctrlKey: true, metaKey: false })).toBe(true)
    expect(shouldBlockBrowserZoom({ kind: "wheel", ctrlKey: false, metaKey: true })).toBe(true)
    expect(shouldBlockBrowserZoom({ kind: "wheel", ctrlKey: false, metaKey: false })).toBe(false)
  })

  it("blocks browser zoom keyboard chords but not canvas shortcuts", () => {
    const input = (key: string, ctrlKey = true): BrowserZoomInput => ({ kind: "keyboard", key, ctrlKey, metaKey: false })
    expect(["+", "=", "-"].every((key) => shouldBlockBrowserZoom(input(key)))).toBe(true)
    expect(shouldBlockBrowserZoom(input("a"))).toBe(false)
    expect(shouldBlockBrowserZoom(input("+", false))).toBe(false)
  })

  it("lets Ctrl+0 reset page zoom, because the canvas binds Shift+0 instead", () => {
    // Blocking it stranded a mis-zoomed page: the chrome stayed oversized and
    // no in-app key could undo it.
    expect(shouldBlockBrowserZoom({ kind: "keyboard", key: "0", ctrlKey: true, metaKey: false })).toBe(false)
    expect(shouldBlockBrowserZoom({ kind: "keyboard", key: "0", ctrlKey: false, metaKey: true })).toBe(false)
  })

  it("installs non-passive capture listeners and removes them symmetrically", async () => {
    const { installBrowserZoomGuard } = await import("./browser-zoom-guard")
    const addEventListener = vi.fn()
    const removeEventListener = vi.fn()
    const cleanup = installBrowserZoomGuard({ addEventListener, removeEventListener })

    expect(addEventListener).toHaveBeenCalledWith("wheel", expect.any(Function), { capture: true, passive: false })
    expect(addEventListener).toHaveBeenCalledWith("keydown", expect.any(Function), { capture: true })
    cleanup()
    expect(removeEventListener).toHaveBeenCalledTimes(2)
  })
})
