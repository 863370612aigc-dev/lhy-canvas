import { describe, expect, it } from "vitest"

import {
  resolveCanvasRecoveryPlan,
  type CanvasRecoveryComparison,
} from "./canvas-recovery-plan"

const browserEmpty: CanvasRecoveryComparison = {
  status: "conflict",
  reason: "browser-empty",
  browserRevision: null,
  serverRevision: "server-1",
  mutationsBlocked: true,
  importAllowed: false,
  choices: ["use-server"],
}

const revisionMismatch: CanvasRecoveryComparison = {
  status: "conflict",
  reason: "revision-mismatch",
  browserRevision: "browser-1",
  serverRevision: "server-1",
  mutationsBlocked: true,
  importAllowed: false,
  choices: ["use-browser", "use-server"],
}

const browserNew: CanvasRecoveryComparison = {
  status: "browser-new",
  browserRevision: "browser-1",
  serverRevision: null,
  mutationsBlocked: true,
  importAllowed: false,
  choices: ["use-browser"],
}

const everyComparison = [browserEmpty, revisionMismatch, browserNew]

describe("canvas recovery plan", () => {
  it("opens a fresh browser onto the stored canvas without asking", () => {
    // A new browser opening an existing project holds nothing, so loading the
    // server canvas cannot lose anything and needs no dialog.
    const plan = resolveCanvasRecoveryPlan(browserEmpty)
    expect(plan.autoRestoreServer).toBe(true)
    expect(plan.requiresUserChoice).toBe(false)
    expect(plan.captureSafetyCopy).toBe(false)
  })

  it("blocks on a revision conflict and leaves the choice to the user", () => {
    const plan = resolveCanvasRecoveryPlan(revisionMismatch)
    expect(plan.autoRestoreServer).toBe(false)
    expect(plan.requiresUserChoice).toBe(true)
    expect(plan.captureSafetyCopy).toBe(true)
  })

  it("never silently overwrites a browser canvas the server has not seen", () => {
    const plan = resolveCanvasRecoveryPlan(browserNew)
    expect(plan.autoRestoreServer).toBe(false)
    expect(plan.captureSafetyCopy).toBe(true)
  })

  it("acknowledges a first sync differently from overwriting the server", () => {
    expect(resolveCanvasRecoveryPlan(browserNew).publishAcknowledgement).toBe("browser-new")
    expect(resolveCanvasRecoveryPlan(revisionMismatch).publishAcknowledgement).toBe("browser-wins")
    expect(resolveCanvasRecoveryPlan(browserEmpty).publishAcknowledgement).toBe("browser-wins")
  })

  it("only ever skips the safety copy when it also skips asking", () => {
    // The safety property: acting without asking and discarding the browser
    // canvas without a copy must never come apart.
    for (const comparison of everyComparison) {
      const plan = resolveCanvasRecoveryPlan(comparison)
      expect(plan.captureSafetyCopy).toBe(!plan.autoRestoreServer)
    }
  })

  it("never both acts on its own and demands a choice", () => {
    for (const comparison of everyComparison) {
      const plan = resolveCanvasRecoveryPlan(comparison)
      expect(plan.autoRestoreServer && plan.requiresUserChoice).toBe(false)
    }
  })

  it("auto-restores only when the browser is genuinely empty", () => {
    for (const comparison of everyComparison) {
      const plan = resolveCanvasRecoveryPlan(comparison)
      const isEmptyBrowser =
        comparison.status === "conflict" && comparison.reason === "browser-empty"
      expect(plan.autoRestoreServer).toBe(isEmptyBrowser)
    }
  })
})
