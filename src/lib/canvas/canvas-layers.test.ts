import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

const css = readFileSync(resolve(process.cwd(), "src", "app", "globals.css"), "utf8")

function tokenValue(name: string): number {
  const match = css.match(new RegExp(`--${name}:\\s*(\\d+);`))
  if (!match) throw new Error(`Layer token --${name} is not defined in globals.css`)
  return Number(match[1])
}

function escapeSelector(selector: string) {
  return selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** The `z-index` declared by the first rule whose selector matches exactly. */
function ruleZIndex(selector: string): string {
  const match = css.match(
    new RegExp(`${escapeSelector(selector)}\\s*\\{[^}]*?z-index:\\s*([^;]+);`, "s")
  )
  if (!match) throw new Error(`No z-index found for ${selector}`)
  return match[1].trim()
}

function ruleBody(selector: string): string {
  return css.match(new RegExp(`${escapeSelector(selector)}\\s*\\{[^}]*\\}`, "s"))?.[0] ?? ""
}

/**
 * The ladder, lowest first. The ordering rule is passivity: what the pointer
 * passes through sits under what the user aims at, and anything transient that
 * is asking to be read sits over the furniture it covers.
 */
const LADDER = [
  "canvas-z-link",
  "canvas-z-node-chrome",
  "canvas-z-node-actions",
  "canvas-z-node-control",
  "canvas-z-node-composer",
  "canvas-z-node-port",
  "canvas-z-node-control-open",
  "canvas-z-node-port-menu",
  "canvas-z-app-chrome",
  "canvas-z-canvas-menu",
  "canvas-z-app-menu",
  "canvas-z-rail",
  "canvas-z-panel",
  "canvas-z-dialog",
  "canvas-z-dialog-menu",
] as const

describe("canvas layering ladder", () => {
  it("is strictly ascending", () => {
    const values = LADDER.map(tokenValue)
    for (let index = 1; index < values.length; index += 1) {
      expect(
        values[index],
        `${LADDER[index]} must sit above ${LADDER[index - 1]}`
      ).toBeGreaterThan(values[index - 1])
    }
  })

  it("keeps passive node chrome under every control the user aims at", () => {
    // The reported bug: chrome sat above the size bar, so an open preset list
    // was painted over by the node label of whatever sat behind it.
    expect(tokenValue("canvas-z-node-chrome")).toBeLessThan(tokenValue("canvas-z-node-control"))
    expect(tokenValue("canvas-z-node-chrome")).toBeLessThan(tokenValue("canvas-z-node-actions"))
  })

  it("lets an opened popover cover the ports it overlaps", () => {
    // Ports used to sit at 1000, above every menu on the board.
    expect(tokenValue("canvas-z-node-port")).toBeLessThan(tokenValue("canvas-z-node-control-open"))
    expect(tokenValue("canvas-z-node-port")).toBeLessThan(tokenValue("canvas-z-canvas-menu"))
    expect(tokenValue("canvas-z-node-port")).toBeLessThan(tokenValue("canvas-z-app-menu"))
  })

  it("puts transient surfaces over the furniture they cover", () => {
    expect(tokenValue("canvas-z-app-chrome")).toBeLessThan(tokenValue("canvas-z-canvas-menu"))
    expect(tokenValue("canvas-z-rail")).toBeLessThan(tokenValue("canvas-z-dialog"))
    expect(tokenValue("canvas-z-dialog")).toBeLessThan(tokenValue("canvas-z-dialog-menu"))
  })
})

describe("canvas layering wiring", () => {
  it("drives every band member from the tokens", () => {
    const expected: Record<string, string> = {
      ".video-node-link-layer": "var(--canvas-z-link)",
      ".canvas-media-node-chrome-layer": "var(--canvas-z-node-chrome)",
      ".canvas-media-node-actions": "var(--canvas-z-node-actions)",
      ".canvas-size-floating-bar": "var(--canvas-z-node-control)",
      ".generation-panel-floating": "var(--canvas-z-node-composer)",
      ".canvas-data-port": "var(--canvas-z-node-port)",
      ".canvas-size-floating-bar.is-preset-open": "var(--canvas-z-node-control-open)",
      ".canvas-data-input-menu": "var(--canvas-z-node-port-menu)",
      ".canvas-main-toolbar-shell": "var(--canvas-z-app-chrome)",
      ".canvas-agent-reopen-handle": "var(--canvas-z-app-chrome)",
      ".canvas-add-node-menu__backdrop": "var(--canvas-z-canvas-menu)",
      ".canvas-add-node-menu": "calc(var(--canvas-z-canvas-menu) + 1)",
      ".canvas-project-header__menu": "var(--canvas-z-app-menu)",
      ".dark-select__listbox": "var(--canvas-z-dialog-menu)",
      ".image-generation-settings__popover": "var(--canvas-z-app-menu)",
      ".canvas-editor-overlay": "var(--canvas-z-dialog)",
      ".canvas-api-config-backdrop": "var(--canvas-z-dialog)",
    }

    for (const [selector, value] of Object.entries(expected)) {
      expect(ruleZIndex(selector), selector).toBe(value)
    }
  })

  it("keeps a menu above its own backdrop", () => {
    expect(ruleZIndex(".canvas-add-node-menu")).toContain("+ 1")
    expect(ruleZIndex(".canvas-add-node-menu__backdrop")).toBe("var(--canvas-z-canvas-menu)")
  })

  it("leaves no Tailwind z-utility on a band member to fight the tokens", () => {
    // `@apply z-30` competes by source order rather than by the ladder.
    for (const selector of [
      ".video-node-link-layer",
      ".canvas-size-floating-bar",
      ".generation-panel-floating",
      ".canvas-main-toolbar-shell",
    ]) {
      expect(ruleBody(selector), selector).not.toMatch(/@apply[^;]*\bz-\d/)
    }
  })
})
