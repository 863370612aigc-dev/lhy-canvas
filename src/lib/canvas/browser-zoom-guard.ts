export type BrowserZoomInput =
  | Readonly<{ kind: "wheel"; ctrlKey: boolean; metaKey: boolean }>
  | Readonly<{ kind: "keyboard"; key: string; ctrlKey: boolean; metaKey: boolean }>

type BrowserZoomEventTarget = Pick<Window, "addEventListener" | "removeEventListener">

/**
 * Blocked only where the canvas offers the same gesture, so the browser and
 * the canvas never both act on one input.
 *
 * `Ctrl+0` is deliberately absent. tldraw binds zoom-to-100% to `Shift+0`, not
 * `Ctrl+0`, so blocking `Ctrl+0` took away the browser's page-zoom reset and
 * put nothing in its place. A page left at 150% then had no keyboard way back:
 * every in-app shortcut is swallowed, and the app's own chrome stays oversized
 * until the user finds Chrome's zoom menu.
 */
const CANVAS_OWNED_ZOOM_KEYS = ["+", "=", "-"] as const

export function shouldBlockBrowserZoom(input: BrowserZoomInput): boolean {
  if (!input.ctrlKey && !input.metaKey) return false
  if (input.kind === "wheel") return true
  return (CANVAS_OWNED_ZOOM_KEYS as readonly string[]).includes(input.key)
}

export function installBrowserZoomGuard(target: BrowserZoomEventTarget = window): () => void {
  const handleWheel = (event: WheelEvent) => {
    if (shouldBlockBrowserZoom({ kind: "wheel", ctrlKey: event.ctrlKey, metaKey: event.metaKey })) {
      event.preventDefault()
    }
  }
  const handleKeyboard = (event: KeyboardEvent) => {
    if (shouldBlockBrowserZoom({ kind: "keyboard", key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey })) {
      event.preventDefault()
    }
  }
  const wheelOptions = { capture: true, passive: false } as const
  const keyboardOptions = { capture: true } as const
  target.addEventListener("wheel", handleWheel as EventListener, wheelOptions)
  target.addEventListener("keydown", handleKeyboard as EventListener, keyboardOptions)
  return () => {
    target.removeEventListener("wheel", handleWheel as EventListener, wheelOptions)
    target.removeEventListener("keydown", handleKeyboard as EventListener, keyboardOptions)
  }
}
