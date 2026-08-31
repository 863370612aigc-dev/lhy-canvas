export type PaletteKeyAction =
  | "open"
  | "close"
  | "next"
  | "previous"
  | "first"
  | "last"
  | "run"

export type PaletteKeyEvent = {
  readonly key: string
  readonly metaKey?: boolean
  readonly ctrlKey?: boolean
  readonly altKey?: boolean
  readonly shiftKey?: boolean
  /** True while an IME is composing text from the keystrokes. */
  readonly isComposing?: boolean
}

/**
 * The chord that opens the palette.
 *
 * Both ⌘K and Ctrl+K are accepted everywhere rather than being switched on the
 * platform. Detecting the platform from the user agent is unreliable, and a
 * user on a Mac keyboard plugged into a PC — or the reverse — should not have
 * to find out which half of that guess applies to them.
 */
export function isPaletteHotkey(event: PaletteKeyEvent): boolean {
  if (event.isComposing) return false
  if (event.key.toLowerCase() !== "k") return false
  if (event.altKey || event.shiftKey) return false
  return Boolean(event.metaKey || event.ctrlKey)
}

/**
 * The chord that opens node search on the canvas.
 *
 * It takes over the browser's own find, which is the right trade here: the
 * browser can only search the DOM, and a canvas node that is scrolled out of
 * view is not in the DOM at all, so the built-in find silently reports nothing
 * for text that is plainly on the canvas.
 */
export function isNodeSearchHotkey(event: PaletteKeyEvent): boolean {
  // An IME may report a composing keystroke as any key; nothing pressed mid
  // composition is meant for us.
  if (event.isComposing) return false
  if (event.key.toLowerCase() !== "f") return false
  if (event.altKey || event.shiftKey) return false
  return Boolean(event.metaKey || event.ctrlKey)
}

/**
 * What a keypress means, given whether the palette is open.
 *
 * Nothing at all while an IME is composing. Typing Chinese means pressing
 * ArrowDown to walk the candidate list and Enter to commit a candidate — the
 * exact keys this function otherwise claims. Acting on them would move the
 * highlight and run whatever it landed on while the user was still typing the
 * search term, which is the worst possible time to run a command.
 *
 * `Tab` is deliberately absent. Several editors run the highlighted command on
 * Tab, which surprises anyone who pressed it expecting to move focus, and the
 * surprise costs a real action rather than a wasted keystroke. Enter is the
 * only key that runs anything.
 */
export function resolvePaletteKey(
  event: PaletteKeyEvent,
  options: { readonly open: boolean }
): PaletteKeyAction | null {
  if (event.isComposing) return null
  if (isPaletteHotkey(event)) return options.open ? "close" : "open"
  if (!options.open) return null

  switch (event.key) {
    case "Escape":
      return "close"
    case "ArrowDown":
      return "next"
    case "ArrowUp":
      return "previous"
    case "Home":
      return "first"
    case "End":
      return "last"
    case "Enter":
      return "run"
    // Emacs-style motion, because the hands are already on the home row and
    // several people reach for it before the arrows.
    case "n":
      return event.ctrlKey && !event.metaKey ? "next" : null
    case "p":
      return event.ctrlKey && !event.metaKey ? "previous" : null
    default:
      return null
  }
}

/**
 * Where the highlight lands after a move.
 *
 * Wrapping is what makes one key enough to reach the last item in a short
 * list. Clamping to an empty list returns 0 rather than -1 so callers never
 * index with a negative number.
 */
export function moveSelection(
  index: number,
  action: PaletteKeyAction,
  length: number
): number {
  if (length <= 0) return 0
  const current = clampSelection(index, length)
  switch (action) {
    case "next":
      return (current + 1) % length
    case "previous":
      return (current - 1 + length) % length
    case "first":
      return 0
    case "last":
      return length - 1
    default:
      return current
  }
}

/**
 * Keep a highlight inside a list that just changed size.
 *
 * Typing another character shortens the results; a highlight left pointing
 * past the end would make Enter do nothing, which reads as the palette being
 * broken rather than as the selection having moved.
 */
export function clampSelection(index: number, length: number): number {
  if (length <= 0) return 0
  if (!Number.isFinite(index) || index < 0) return 0
  return Math.min(Math.trunc(index), length - 1)
}
