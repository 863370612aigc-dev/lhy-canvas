import { describe, expect, it } from "vitest"

import {
  clampSelection,
  isNodeSearchHotkey,
  isPaletteHotkey,
  moveSelection,
  resolvePaletteKey,
} from "./keys"

describe("the opening chord", () => {
  it("accepts both ⌘K and Ctrl+K, on every platform", () => {
    // Guessing the platform from the user agent is unreliable, and a Mac
    // keyboard on a PC should not have to find out which half of the guess
    // applies.
    expect(isPaletteHotkey({ key: "k", metaKey: true })).toBe(true)
    expect(isPaletteHotkey({ key: "k", ctrlKey: true })).toBe(true)
    expect(isPaletteHotkey({ key: "K", metaKey: true })).toBe(true)
  })

  it("ignores a bare k, so typing never opens the palette", () => {
    expect(isPaletteHotkey({ key: "k" })).toBe(false)
  })

  it("ignores the chord with extra modifiers, which belong to other bindings", () => {
    expect(isPaletteHotkey({ key: "k", metaKey: true, shiftKey: true })).toBe(false)
    expect(isPaletteHotkey({ key: "k", ctrlKey: true, altKey: true })).toBe(false)
  })
})

describe("keys while the palette is closed", () => {
  it("opens on the chord and does nothing else", () => {
    expect(resolvePaletteKey({ key: "k", metaKey: true }, { open: false })).toBe("open")
    for (const key of ["Escape", "ArrowDown", "Enter", "a"]) {
      expect(resolvePaletteKey({ key }, { open: false })).toBeNull()
    }
  })
})

describe("keys while the palette is open", () => {
  const open = { open: true }

  it("toggles shut on the same chord", () => {
    expect(resolvePaletteKey({ key: "k", metaKey: true }, open)).toBe("close")
  })

  it("moves, jumps and runs", () => {
    expect(resolvePaletteKey({ key: "ArrowDown" }, open)).toBe("next")
    expect(resolvePaletteKey({ key: "ArrowUp" }, open)).toBe("previous")
    expect(resolvePaletteKey({ key: "Home" }, open)).toBe("first")
    expect(resolvePaletteKey({ key: "End" }, open)).toBe("last")
    expect(resolvePaletteKey({ key: "Enter" }, open)).toBe("run")
    expect(resolvePaletteKey({ key: "Escape" }, open)).toBe("close")
  })

  it("accepts Ctrl-n and Ctrl-p as motion", () => {
    expect(resolvePaletteKey({ key: "n", ctrlKey: true }, open)).toBe("next")
    expect(resolvePaletteKey({ key: "p", ctrlKey: true }, open)).toBe("previous")
  })

  it("leaves a plain n or p to the text field", () => {
    expect(resolvePaletteKey({ key: "n" }, open)).toBeNull()
    expect(resolvePaletteKey({ key: "p" }, open)).toBeNull()
  })

  it("never runs a command on Tab", () => {
    // Tab is pressed to move focus. Running the highlighted command instead
    // costs a real action, not just a keystroke.
    expect(resolvePaletteKey({ key: "Tab" }, open)).toBeNull()
    expect(resolvePaletteKey({ key: "Tab", shiftKey: true }, open)).toBeNull()
  })
})

describe("moving the highlight", () => {
  it("wraps at both ends, so one key reaches the far item", () => {
    expect(moveSelection(2, "next", 3)).toBe(0)
    expect(moveSelection(0, "previous", 3)).toBe(2)
  })

  it("jumps to either end", () => {
    expect(moveSelection(1, "first", 3)).toBe(0)
    expect(moveSelection(1, "last", 3)).toBe(2)
  })

  it("stays at zero on an empty list rather than going negative", () => {
    expect(moveSelection(0, "next", 0)).toBe(0)
    expect(moveSelection(0, "previous", 0)).toBe(0)
  })

  it("does nothing for an action that is not a move", () => {
    expect(moveSelection(1, "run", 3)).toBe(1)
  })
})

describe("keeping the highlight valid", () => {
  it("pulls a highlight back inside a list that just shrank", () => {
    // Typing another character shortens the results; a highlight past the end
    // makes Enter do nothing, which reads as the palette being broken.
    expect(clampSelection(9, 3)).toBe(2)
  })

  it("refuses to return a negative index", () => {
    expect(clampSelection(-4, 3)).toBe(0)
    expect(clampSelection(Number.NaN, 3)).toBe(0)
    expect(clampSelection(2, 0)).toBe(0)
  })
})

describe("the node-search chord", () => {
  it("accepts both ⌘F and Ctrl+F", () => {
    expect(isNodeSearchHotkey({ key: "f", metaKey: true })).toBe(true)
    expect(isNodeSearchHotkey({ key: "F", ctrlKey: true })).toBe(true)
  })

  it("ignores a bare f, and the chord with extra modifiers", () => {
    expect(isNodeSearchHotkey({ key: "f" })).toBe(false)
    expect(isNodeSearchHotkey({ key: "f", metaKey: true, shiftKey: true })).toBe(false)
  })

  it("stays distinct from the palette chord", () => {
    // Two overlays on one key would fight each other.
    expect(isNodeSearchHotkey({ key: "k", metaKey: true })).toBe(false)
    expect(isPaletteHotkey({ key: "f", metaKey: true })).toBe(false)
  })
})

describe("while an IME is composing", () => {
  it("claims nothing at all", () => {
    // Typing Chinese means ArrowDown to walk the candidate list and Enter to
    // commit one — the exact keys this module otherwise claims. Acting on them
    // would run a command while the user was still typing the search term.
    for (const key of ["ArrowDown", "ArrowUp", "Enter", "Escape", "Home", "End"]) {
      expect(resolvePaletteKey({ key, isComposing: true }, { open: true })).toBeNull()
    }
  })

  it("resumes the moment composition ends", () => {
    expect(resolvePaletteKey({ key: "Enter", isComposing: false }, { open: true })).toBe("run")
    expect(resolvePaletteKey({ key: "Enter" }, { open: true })).toBe("run")
  })

  it("ignores both chords too, since a composing keystroke can report any key", () => {
    expect(isPaletteHotkey({ key: "k", metaKey: true, isComposing: true })).toBe(false)
    expect(isNodeSearchHotkey({ key: "f", metaKey: true, isComposing: true })).toBe(false)
    expect(resolvePaletteKey({ key: "k", metaKey: true, isComposing: true }, { open: false })).toBeNull()
  })
})
