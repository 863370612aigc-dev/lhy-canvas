import { describe, expect, it } from "vitest"

import {
  UPSTREAM_MISSING_MESSAGE,
  hasUsableCanvasTextPrompt,
  resolveGenerationGate,
} from "./generation-readiness"

describe("generation readiness", () => {
  it("requires resolved non-whitespace upstream text before enabling paid generation", () => {
    expect(hasUsableCanvasTextPrompt([])).toBe(false)
    expect(hasUsableCanvasTextPrompt(["", "   "])).toBe(false)
    expect(hasUsableCanvasTextPrompt(["", "真实的上游提示词"])).toBe(true)
  })
})

describe("generation gate", () => {
  it("allows a node with a prompt and intact upstream", () => {
    expect(
      resolveGenerationGate({ nodeDataState: "fresh", hasUsablePrompt: true })
    ).toEqual({ allowed: true })
  })

  it("blocks on a missing upstream node", () => {
    expect(
      resolveGenerationGate({ nodeDataState: "missing", hasUsablePrompt: true })
    ).toEqual({
      allowed: false,
      reason: "missing",
      message: UPSTREAM_MISSING_MESSAGE,
    })
  })

  it("blocks when the resolved transfer is missing even if the node looks fresh", () => {
    // The node's own graph state can lag the transfer that generation will
    // actually send, so both are checked.
    expect(
      resolveGenerationGate({
        nodeDataState: "fresh",
        transferState: "missing",
        hasUsablePrompt: true,
      }).allowed
    ).toBe(false)
  })

  it("blocks without a usable prompt", () => {
    expect(
      resolveGenerationGate({ nodeDataState: "fresh", hasUsablePrompt: false })
    ).toMatchObject({ allowed: false, reason: "no-prompt" })
  })

  it("blocks while a generation is already running", () => {
    expect(
      resolveGenerationGate({
        nodeDataState: "fresh",
        hasUsablePrompt: true,
        isBusy: true,
      })
    ).toMatchObject({ allowed: false, reason: "busy" })
  })

  it("lets an already-submitted task resume despite a broken upstream", () => {
    // The provider is already working on this task and it has been paid for;
    // refusing to poll it would strand the result.
    expect(
      resolveGenerationGate({
        nodeDataState: "missing",
        hasUsablePrompt: false,
        isResumableTask: true,
      })
    ).toEqual({ allowed: true })
  })

  it("still refuses a resumable task while another run is in flight", () => {
    expect(
      resolveGenerationGate({
        nodeDataState: "fresh",
        hasUsablePrompt: true,
        isResumableTask: true,
        isBusy: true,
      })
    ).toMatchObject({ allowed: false, reason: "busy" })
  })

  it("treats stale upstream as generatable", () => {
    // Stale reruns with the latest upstream value; only missing blocks.
    expect(
      resolveGenerationGate({
        nodeDataState: "stale",
        transferState: "stale",
        hasUsablePrompt: true,
      })
    ).toEqual({ allowed: true })
  })
})
