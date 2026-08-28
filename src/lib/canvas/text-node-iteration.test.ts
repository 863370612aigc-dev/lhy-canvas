import { describe, expect, it } from "vitest"

import {
  buildTextIterationContext,
  completeTextIterationMeta,
  getPendingTextComposerPrompt,
} from "./text-node-iteration"

describe("text node overwrite iteration", () => {
  it("does not restore a legacy instruction that was already used", () => {
    expect(getPendingTextComposerPrompt({ composerPrompt: "写一段沙漠机器人故事" })).toBe("")
  })

  it("restores only an explicitly pending revision draft", () => {
    expect(getPendingTextComposerPrompt({
      composerPrompt: "把时间改成黄昏",
      composerPromptPending: true,
    })).toBe("把时间改成黄昏")
  })

  it("puts the current result before external inputs and removes duplicates", () => {
    expect(buildTextIterationContext({
      currentContent: " 当前版本 ",
      upstreamText: ["外部设定", "当前版本", "", "外部设定"],
    })).toEqual(["当前版本", "外部设定"])
  })

  it("overwrites the result and clears only the submitted draft", () => {
    const updatedAt = "2026-08-27T08:00:00.000Z"
    expect(completeTextIterationMeta(
      {
        kind: "text-node",
        content: "旧结果",
        prompt: "旧结果",
        composerPrompt: "把时间改成黄昏",
        composerPromptPending: true,
        custom: "keep-me",
      },
      { content: "新结果", updatedAt },
    )).toEqual({
      kind: "text-node",
      asuiNode: "text-node",
      editorMode: "writing",
      content: "新结果",
      prompt: "新结果",
      composerPrompt: "",
      composerPromptPending: false,
      custom: "keep-me",
      updatedAt,
    })
  })
})
