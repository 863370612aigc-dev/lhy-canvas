import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

const globalCss = readFileSync(
  resolve(process.cwd(), "src", "app", "globals.css"),
  "utf8"
)

function cssRule(selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return globalCss.match(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`))?.[1] ?? ""
}

describe("canvas viewport chrome layout", () => {
  it("uses the same compact row token for the top and bottom toolbars", () => {
    expect(cssRule(".canvas-main-toolbar")).toContain("height: var(--canvas-chrome-row)")
    expect(cssRule(".canvas-surface .tlui-menu-zone")).toContain(
      "height: var(--canvas-chrome-row)"
    )
    expect(cssRule(".canvas-project-header")).toContain(
      "height: var(--canvas-chrome-row)"
    )
  })

  it("uses one narrow-screen breakpoint for the Agent overlay", () => {
    expect(globalCss).not.toContain("@media (max-width: 860px)")
  })
})
