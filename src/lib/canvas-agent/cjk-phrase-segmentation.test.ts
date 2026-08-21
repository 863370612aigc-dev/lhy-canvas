import { describe, expect, it } from "vitest"

import { segmentCanvasAgentText } from "./cjk-phrase-segmentation"

describe("segmentCanvasAgentText", () => {
  it("keeps visual-production phrases atomic across narrow Chinese lines", () => {
    const segments = segmentCanvasAgentText(
      "采用24mm广角镜头，上海城市天际线在黄金时刻呈现橙金色标志性建筑，并保持清晰锐利。"
    )
    const atomicText = segments.filter((segment) => segment.atomic).map((segment) => segment.text)

    expect(atomicText).toContain("广角镜头")
    expect(atomicText).toContain("上海城市天际线")
    expect(atomicText).toContain("黄金时刻")
    expect(atomicText).toContain("橙金")
    expect(atomicText).toContain("标志性建筑")
    expect(atomicText).toContain("清晰锐利")
  })
})
