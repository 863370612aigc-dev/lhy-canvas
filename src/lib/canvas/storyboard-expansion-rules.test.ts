import { describe, expect, it } from "vitest"

import { resolveExpansionPrompt, storyboardNodeLabel } from "./storyboard-expansion-rules"

describe("storyboard expansion rules", () => {
  it("uses the authored shot prompt when no node exists yet", () => {
    expect(
      resolveExpansionPrompt({ authoredPrompt: "画面：城市清晨" })
    ).toBe("画面：城市清晨")
  })

  it("keeps a hand-edited prompt when re-expanding", () => {
    expect(
      resolveExpansionPrompt({
        authoredPrompt: "画面：城市黄昏",
        existingPrompt: "我自己改过的",
        existingPromptIsManual: true,
      })
    ).toBe("我自己改过的")
  })

  it("refreshes a storyboard-authored prompt from the shot text", () => {
    expect(
      resolveExpansionPrompt({
        authoredPrompt: "画面：城市黄昏",
        existingPrompt: "画面：城市清晨",
        existingPromptIsManual: false,
      })
    ).toBe("画面：城市黄昏")
  })

  it("falls back to the authored prompt when a manual prompt is empty", () => {
    // A node flagged manual but holding nothing must not produce an empty
    // generation prompt.
    expect(
      resolveExpansionPrompt({
        authoredPrompt: "画面：城市黄昏",
        existingPrompt: "   ",
        existingPromptIsManual: true,
      })
    ).toBe("画面：城市黄昏")
  })

  it("labels a node by its shot index, never by position among survivors", () => {
    expect(storyboardNodeLabel("分镜", 0, "开场")).toBe("分镜 01 · 开场")
    expect(storyboardNodeLabel("分镜视频", 2, "收尾")).toBe("分镜视频 03 · 收尾")
  })

  it("omits the separator when a shot has no title", () => {
    expect(storyboardNodeLabel("分镜", 4, "")).toBe("分镜 05")
    expect(storyboardNodeLabel("分镜", 4, "   ")).toBe("分镜 05")
  })
})
