import { describe, expect, it } from "vitest"

import { resolveCanvasPromptTransfer } from "./data-transfer"

describe("canvas data transfer", () => {
  it("passes current upstream text into the real generation prompt before local text", () => {
    const transfer = resolveCanvasPromptTransfer("本地补充", [
      {
        sourceNodeId: "text-a",
        state: "fresh",
        value: "真实的上游提示词",
      },
    ])

    expect(transfer).toEqual({
      prompt: "真实的上游提示词\n\n本地补充",
      state: "fresh",
      sourceNodeIds: ["text-a"],
    })
  })

  it("uses the latest stale value for rerun while preserving the stale state", () => {
    const transfer = resolveCanvasPromptTransfer("", [
      {
        sourceNodeId: "text-a",
        state: "stale",
        value: "上游刚刚修改后的内容",
      },
    ])

    expect(transfer).toEqual({
      prompt: "上游刚刚修改后的内容",
      state: "stale",
      sourceNodeIds: ["text-a"],
    })
  })

  it("does not invent a payload for a missing source", () => {
    const transfer = resolveCanvasPromptTransfer("本地补充", [
      {
        sourceNodeId: "deleted-text",
        state: "missing",
      },
    ])

    expect(transfer).toEqual({
      prompt: "本地补充",
      state: "missing",
      sourceNodeIds: ["deleted-text"],
    })
  })
})
