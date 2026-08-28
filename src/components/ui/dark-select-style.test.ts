import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const css = readFileSync(resolve(process.cwd(), "src", "app", "globals.css"), "utf8")

describe("DarkSelect portal layering", () => {
  it("keeps the portalled listbox above API dialogs", () => {
    const match = css.match(/\.dark-select__listbox\s*\{([\s\S]*?)\}/)
    expect(match?.[1]).toContain("z-index: var(--canvas-z-dialog-menu);")
  })

  it("keeps model options on one compact line and bounds them on narrow screens", () => {
    const optionRule = css.match(/\.dark-select__listbox button\s*\{([\s\S]*?)\}/)?.[1] ?? ""
    expect(optionRule).toContain("height: 36px;")
    expect(optionRule).toContain("white-space: nowrap;")
    expect(css).toContain(".dark-select__listbox button > span")
    expect(css).toContain("@media (max-width: 420px)")
    expect(css).toContain("max-width: calc(100vw - 16px)")
  })
})
