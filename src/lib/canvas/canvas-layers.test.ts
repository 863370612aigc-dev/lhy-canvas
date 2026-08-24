import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

const css = readFileSync(resolve(process.cwd(), "src", "app", "globals.css"), "utf8")

function tokenValue(name: string): number {
  const match = css.match(new RegExp(`--${name}:\\s*(\\d+);`))
  if (!match) throw new Error(`Layer token --${name} is not defined in globals.css`)
  return Number(match[1])
}

/** Reads the `z-index` of the first rule whose selector matches exactly. */
function ruleZIndex(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const match = css.match(new RegExp(`${escaped}\\s*\\{[^}]*?z-index:\\s*([^;]+);`, "s"))
  if (!match) throw new Error(`No z-index found for ${selector}`)
  return match[1].trim()
}

describe("canvas surface layering", () => {
  it("orders the canvas cluster by how much the user aims at it", () => {
    const link = tokenValue("canvas-z-link")
    const chrome = tokenValue("canvas-z-node-chrome")
    const actions = tokenValue("canvas-z-node-actions")
    const control = tokenValue("canvas-z-node-control")
    const controlOpen = tokenValue("canvas-z-node-control-open")
    const port = tokenValue("canvas-z-node-port")
    const portMenu = tokenValue("canvas-z-node-port-menu")

    expect(link).toBeLessThan(chrome)
    expect(chrome).toBeLessThan(actions)
    expect(actions).toBeLessThan(control)
    expect(control).toBeLessThan(controlOpen)
    expect(controlOpen).toBeLessThan(port)
    expect(port).toBeLessThan(portMenu)
  })

  it("keeps passive node chrome under every control the user aims at", () => {
    // The regression: chrome sat above the size bar, so an open preset list
    // was painted over by the node label of whatever sat behind it.
    expect(tokenValue("canvas-z-node-chrome")).toBeLessThan(tokenValue("canvas-z-node-control"))
  })

  it("drives the cluster from the tokens rather than loose numbers", () => {
    expect(ruleZIndex(".canvas-media-node-chrome-layer")).toBe("var(--canvas-z-node-chrome)")
    expect(ruleZIndex(".canvas-media-node-actions")).toBe("var(--canvas-z-node-actions)")
    expect(ruleZIndex(".canvas-size-floating-bar")).toBe("var(--canvas-z-node-control)")
    expect(ruleZIndex(".canvas-size-floating-bar.is-preset-open")).toBe(
      "var(--canvas-z-node-control-open)"
    )
    expect(ruleZIndex(".canvas-data-port")).toBe("var(--canvas-z-node-port)")
    expect(ruleZIndex(".canvas-data-input-menu")).toBe("var(--canvas-z-node-port-menu)")
    expect(ruleZIndex(".video-node-link-layer")).toBe("var(--canvas-z-link)")
  })

  it("does not leave a Tailwind z-utility on the cluster to fight the tokens", () => {
    // `@apply z-30` would win or lose by source order rather than by the ladder.
    for (const selector of [
      ".canvas-size-floating-bar",
      ".video-node-link-layer",
    ]) {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      const rule = css.match(new RegExp(`${escaped}\\s*\\{[^}]*\\}`, "s"))?.[0] ?? ""
      expect(rule).not.toMatch(/@apply[^;]*\bz-\d/)
    }
  })
})
