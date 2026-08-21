"use client"

import { useEffect, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"

export type CanvasNodeResizeDelta = {
  readonly x: number
  readonly y: number
}

export type CanvasNodeResizeHandleProps = {
  readonly ariaLabel: string
  readonly onResize: (delta: CanvasNodeResizeDelta) => void
}

export function CanvasNodeResizeHandle({ ariaLabel, onResize }: CanvasNodeResizeHandleProps) {
  const cleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => () => cleanupRef.current?.(), [])

  const startResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    if (cleanupRef.current) return
    const pointerId = event.pointerId
    const handle = event.currentTarget
    const origin = { x: event.clientX, y: event.clientY }
    const move = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return
      onResize({
        x: pointerEvent.clientX - origin.x,
        y: pointerEvent.clientY - origin.y,
      })
    }
    const cleanup = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", end)
      const hasCapture = typeof handle.hasPointerCapture === "function"
        ? handle.hasPointerCapture(pointerId)
        : typeof handle.releasePointerCapture === "function"
      if (hasCapture) {
        handle.releasePointerCapture?.(pointerId)
      }
      cleanupRef.current = null
    }
    const end = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return
      cleanup()
    }
    handle.setPointerCapture?.(pointerId)
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", end)
    cleanupRef.current = cleanup
  }

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    const distance = event.shiftKey ? 40 : 12
    const delta = event.key === "ArrowRight"
      ? { x: distance, y: 0 }
      : event.key === "ArrowLeft"
        ? { x: -distance, y: 0 }
        : event.key === "ArrowDown"
          ? { x: 0, y: distance }
          : event.key === "ArrowUp"
            ? { x: 0, y: -distance }
            : null
    if (!delta) return
    event.preventDefault()
    event.stopPropagation()
    onResize(delta)
  }

  return (
    <button
      type="button"
      className="canvas-node-resize-handle"
      aria-label={ariaLabel}
      data-canvas-node-interactive
      onPointerDown={startResize}
      onKeyDown={resizeWithKeyboard}
    >
      <span aria-hidden="true" />
    </button>
  )
}
