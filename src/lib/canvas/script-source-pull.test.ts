import { describe, expect, it } from "vitest"

import { resolveScriptSourcePull } from "./script-source-pull"

describe("script source pull", () => {
  it("replaces the script source with the upstream story", () => {
    const pull = resolveScriptSourcePull({
      upstreamTexts: ["城市在清晨醒来。", "主角推开窗。"],
      currentSourceText: "",
    })

    expect(pull).toEqual({
      nextSourceText: "城市在清晨醒来。\n\n主角推开窗。",
      changed: true,
      reason: "pulled",
    })
  })

  it("reports nothing to pull when no upstream text resolves", () => {
    const pull = resolveScriptSourcePull({
      upstreamTexts: ["", "   "],
      currentSourceText: "我自己写的脚本",
    })

    // An empty upstream must never wipe work the user already typed.
    expect(pull.changed).toBe(false)
    expect(pull.reason).toBe("empty")
    expect(pull.nextSourceText).toBe("我自己写的脚本")
  })

  it("reports no change when the script already matches upstream", () => {
    const pull = resolveScriptSourcePull({
      upstreamTexts: ["城市在清晨醒来。"],
      currentSourceText: "城市在清晨醒来。",
    })

    expect(pull.changed).toBe(false)
    expect(pull.reason).toBe("unchanged")
  })

  it("ignores trailing whitespace differences when comparing", () => {
    const pull = resolveScriptSourcePull({
      upstreamTexts: ["城市在清晨醒来。"],
      currentSourceText: "城市在清晨醒来。\n\n  ",
    })

    expect(pull.changed).toBe(false)
    expect(pull.reason).toBe("unchanged")
  })

  it("overwrites hand-written script text because the pull is explicit", () => {
    // The user pressed 从上游取用; honoring it is the point, and undo covers a
    // mistake. Silent merging would leave the script in a state matching
    // neither side.
    const pull = resolveScriptSourcePull({
      upstreamTexts: ["上游的新故事"],
      currentSourceText: "我先前手写的脚本",
    })

    expect(pull.nextSourceText).toBe("上游的新故事")
    expect(pull.changed).toBe(true)
  })

  it("drops duplicate upstream sources so a shared node is not pulled twice", () => {
    const pull = resolveScriptSourcePull({
      upstreamTexts: ["同一段故事", "同一段故事"],
      currentSourceText: "",
    })

    expect(pull.nextSourceText).toBe("同一段故事")
  })
})
