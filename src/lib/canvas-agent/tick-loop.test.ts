import { describe, expect, it } from "vitest"

import type { AgentTaskStatus } from "./task-schema"
import {
  MAX_TICKS_PER_REQUEST,
  decideNextAgentTick,
  type AgentTickDecision,
} from "./tick-loop"

const decide = (
  status: AgentTaskStatus,
  overrides: { previousStatus?: AgentTaskStatus; ticksUsed?: number; maxTicks?: number } = {}
): AgentTickDecision =>
  decideNextAgentTick({
    status,
    previousStatus: overrides.previousStatus ?? "queued",
    ticksUsed: overrides.ticksUsed ?? 1,
    maxTicks: overrides.maxTicks,
  })

describe("agent tick loop", () => {
  it("carries the preparatory run without stopping", () => {
    // These do nothing a provider or the user has to be waited on for; making
    // the browser drive each one was pure round-trip cost.
    for (const status of [
      "understanding",
      "reading-skill",
      "reading-canvas",
      "compiling-prompt",
      "planning",
    ] as AgentTaskStatus[]) {
      expect(decide(status).continue).toBe(true)
    }
  })

  it("hands each generation back to the client", () => {
    // One provider call per request keeps per-step progress visible and keeps
    // a single request from spanning several generations.
    expect(decide("executing")).toEqual({ continue: false, reason: "provider-work" })
  })

  it("stops where only the browser can act", () => {
    expect(decide("writing-canvas")).toEqual({ continue: false, reason: "writing-canvas" })
  })

  it("stops where only the user can act", () => {
    expect(decide("awaiting-confirmation")).toEqual({
      continue: false,
      reason: "awaiting-confirmation",
    })
  })

  it("stops on every terminal status", () => {
    for (const status of [
      "completed",
      "partially-completed",
      "failed",
      "cancelled",
    ] as AgentTaskStatus[]) {
      expect(decide(status)).toEqual({ continue: false, reason: "terminal" })
    }
  })

  it("stops rather than repeating a status that did not advance", () => {
    // The backstop: without it a status that fails to move itself would be
    // ticked over and over until the cap ran out.
    expect(decide("planning", { previousStatus: "planning" })).toEqual({
      continue: false,
      reason: "no-progress",
    })
  })

  it("stops once the safety cap is spent", () => {
    expect(decide("planning", { ticksUsed: 12 })).toEqual({ continue: false, reason: "budget" })
    expect(decide("planning", { ticksUsed: 11 }).continue).toBe(true)
  })

  it("leaves room for the whole preparatory run before the cap bites", () => {
    // queued → understanding → reading-skill → reading-canvas →
    // compiling-prompt → planning is six transitions.
    expect(MAX_TICKS_PER_REQUEST).toBeGreaterThan(6)
  })

  it("prefers a real stopping reason over the cap", () => {
    // A finished task reports why it finished, not that it ran out of budget.
    expect(decide("completed", { ticksUsed: 99 }).continue).toBe(false)
    expect(decide("completed", { ticksUsed: 99 })).toEqual({
      continue: false,
      reason: "terminal",
    })
  })

  it("honours a caller-supplied cap", () => {
    expect(decide("planning", { ticksUsed: 2, maxTicks: 2 }).continue).toBe(false)
  })
})
