/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { useState } from "react"

import { CanvasNodeResizeHandle } from "./canvas-node-resize-handle"

afterEach(cleanup)

describe("CanvasNodeResizeHandle", () => {
  it("reports cumulative pointer delta against the render-time initial size", () => {
    function Harness() {
      const [size, setSize] = useState({ width: 380, height: 360 })
      return (
        <>
          <output data-testid="width">{size.width}</output>
          <CanvasNodeResizeHandle
            ariaLabel="调整节点大小"
            onResize={(delta) => setSize({ width: size.width + delta.x, height: size.height + delta.y })}
          />
        </>
      )
    }

    render(<Harness />)
    const handle = screen.getByRole("button", { name: "调整节点大小" })
    fireEvent.pointerDown(handle, { clientX: 100, clientY: 120 })
    fireEvent.pointerMove(window, { clientX: 110, clientY: 120 })
    fireEvent.pointerMove(window, { clientX: 120, clientY: 120 })

    expect(screen.getByTestId("width").textContent).toBe("400")
  })

  it("stops reporting after pointer cancellation", () => {
    const onResize = vi.fn()
    render(<CanvasNodeResizeHandle ariaLabel="调整节点大小" onResize={onResize} />)
    const handle = screen.getByRole("button", { name: "调整节点大小" })

    fireEvent.pointerDown(handle, { clientX: 100, clientY: 120 })
    fireEvent.pointerMove(window, { clientX: 110, clientY: 120 })
    fireEvent.pointerCancel(window)
    fireEvent.pointerMove(window, { clientX: 120, clientY: 120 })

    expect(onResize).toHaveBeenCalledOnce()
  })

  it("ignores events from other pointers while resizing", () => {
    const onResize = vi.fn()
    render(<CanvasNodeResizeHandle ariaLabel="调整节点大小" onResize={onResize} />)
    const handle = screen.getByRole("button", { name: "调整节点大小" })

    fireEvent.pointerDown(handle, { pointerId: 7, clientX: 100, clientY: 120 })
    fireEvent.pointerMove(window, { pointerId: 8, clientX: 140, clientY: 120 })
    fireEvent.pointerUp(window, { pointerId: 8, clientX: 140, clientY: 120 })
    fireEvent.pointerCancel(window, { pointerId: 8, clientX: 140, clientY: 120 })
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 110, clientY: 120 })

    expect(onResize).toHaveBeenCalledOnce()
    expect(onResize).toHaveBeenCalledWith({ x: 10, y: 0 })
  })

  it("does not let a second pointerdown replace the active resize", () => {
    const onResize = vi.fn()
    render(<CanvasNodeResizeHandle ariaLabel="调整节点大小" onResize={onResize} />)
    const handle = screen.getByRole("button", { name: "调整节点大小" })
    const setPointerCapture = vi.fn()
    Object.defineProperty(handle, "setPointerCapture", { configurable: true, value: setPointerCapture })

    fireEvent.pointerDown(handle, { pointerId: 7, clientX: 100, clientY: 120 })
    fireEvent.pointerDown(handle, { pointerId: 8, clientX: 200, clientY: 220 })
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 112, clientY: 126 })

    expect(setPointerCapture).toHaveBeenCalledOnce()
    expect(setPointerCapture).toHaveBeenCalledWith(7)
    expect(onResize).toHaveBeenCalledWith({ x: 12, y: 6 })
  })

  it("stops reporting after the active pointer ends", () => {
    const onResize = vi.fn()
    render(<CanvasNodeResizeHandle ariaLabel="调整节点大小" onResize={onResize} />)
    const handle = screen.getByRole("button", { name: "调整节点大小" })

    fireEvent.pointerDown(handle, { pointerId: 7, clientX: 100, clientY: 120 })
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 110, clientY: 120 })
    fireEvent.pointerUp(window, { pointerId: 7, clientX: 110, clientY: 120 })
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 120, clientY: 120 })

    expect(onResize).toHaveBeenCalledOnce()
  })

  it("captures the active pointer and releases it when the resize ends", () => {
    const onResize = vi.fn()
    render(<CanvasNodeResizeHandle ariaLabel="调整节点大小" onResize={onResize} />)
    const handle = screen.getByRole("button", { name: "调整节点大小" })
    const setPointerCapture = vi.fn()
    const hasPointerCapture = vi.fn().mockReturnValue(true)
    const releasePointerCapture = vi.fn()
    Object.defineProperty(handle, "setPointerCapture", { configurable: true, value: setPointerCapture })
    Object.defineProperty(handle, "hasPointerCapture", { configurable: true, value: hasPointerCapture })
    Object.defineProperty(handle, "releasePointerCapture", { configurable: true, value: releasePointerCapture })

    fireEvent.pointerDown(handle, { pointerId: 7, clientX: 100, clientY: 120 })
    fireEvent.pointerUp(window, { pointerId: 7, clientX: 100, clientY: 120 })

    expect(setPointerCapture).toHaveBeenCalledWith(7)
    expect(hasPointerCapture).toHaveBeenCalledWith(7)
    expect(releasePointerCapture).toHaveBeenCalledWith(7)
  })

  it("cleans up pointer listeners when unmounted", () => {
    const onResize = vi.fn()
    const { unmount } = render(<CanvasNodeResizeHandle ariaLabel="调整节点大小" onResize={onResize} />)
    const handle = screen.getByRole("button", { name: "调整节点大小" })

    fireEvent.pointerDown(handle, { clientX: 100, clientY: 120 })
    unmount()
    fireEvent.pointerMove(window, { clientX: 120, clientY: 120 })

    expect(onResize).not.toHaveBeenCalled()
  })
})
