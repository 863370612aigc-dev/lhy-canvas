import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const css = readFileSync(resolve(process.cwd(), "src", "app", "globals.css"), "utf8")

function ruleBody(selector: string) {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`Missing CSS rule: ${selector}`)
  const bodyStart = css.indexOf("{", start) + 1
  const bodyEnd = css.indexOf("}", bodyStart)
  return css.slice(bodyStart, bodyEnd)
}

describe("canvas node hairline chrome", () => {
  it("uses the same one-pixel frame token for every generated node family", () => {
    expect(css).toContain("--canvas-node-frame-stroke: 1px;")

    for (const selector of [
      ".canvas-surface .asui-node-frame .tl-frame__body",
      ".canvas-surface .asui-agent-prompt-frame .tl-frame__body",
      ".canvas-surface .asui-text-node-frame .tl-frame__body",
      ".canvas-surface .asui-script-node-frame .tl-frame__body",
      ".canvas-surface .asui-3d-preview-frame .tl-frame__body",
    ]) {
      expect(ruleBody(selector)).toContain("stroke-width: var(--canvas-node-frame-stroke) !important;")
    }
  })
})
