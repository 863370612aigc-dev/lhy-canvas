import { describe, expect, it } from "vitest"

import { hasUsableCanvasTextPrompt } from "./generation-readiness"

describe("generation readiness", () => {
  it("requires resolved non-whitespace upstream text before enabling paid generation", () => {
    expect(hasUsableCanvasTextPrompt([])).toBe(false)
    expect(hasUsableCanvasTextPrompt(["", "   "])).toBe(false)
    expect(hasUsableCanvasTextPrompt(["", "真实的上游提示词"])).toBe(true)
  })
})
