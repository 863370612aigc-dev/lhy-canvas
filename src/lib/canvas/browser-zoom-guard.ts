export type BrowserZoomInput =
  | Readonly<{ kind: "wheel"; ctrlKey: boolean; metaKey: boolean }>
  | Readonly<{ kind: "keyboard"; key: string; ctrlKey: boolean; metaKey: boolean }>

type BrowserZoomEventTarget = Pick<Window, "addEventListener" | "removeEventListener">

export function shouldBlockBrowserZoom(input: BrowserZoomInput): boolean {
  if (!input.ctrlKey && !input.metaKey) return false
  if (input.kind === "wheel") return true
  return ["+", "=", "-", "0"].includes(input.key)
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
