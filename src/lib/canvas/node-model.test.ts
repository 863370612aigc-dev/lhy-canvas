import { describe, expect, it } from "vitest"

import { buildNodeModelChoices, resolveNodeModelId, withNodeModelId } from "./node-model"

describe("node model metadata", () => {
  it("keeps old canvases compatible by falling back when modelId is absent or malformed", () => {
    expect(resolveNodeModelId({}, "gpt-image-1")).toBe("gpt-image-1")
    expect(resolveNodeModelId({ modelId: 123 }, "gpt-image-1")).toBe("gpt-image-1")
    expect(resolveNodeModelId({ modelId: "  seedream-5-pro  " }, "gpt-image-1")).toBe("seedream-5-pro")
  })

  it("writes a node-specific model without dropping existing metadata", () => {
    expect(withNodeModelId({ kind: "image-holder", status: "draft" }, " seedream-5-pro ")).toEqual({
      kind: "image-holder",
      status: "draft",
      modelId: "seedream-5-pro",
    })
  })

  it("keeps the current and fallback models reachable around the confirmed catalog", () => {
    expect(buildNodeModelChoices({
      catalogModels: ["seedream-5-pro", "openai/gpt-image-1", "seedream-5-pro"],
      currentModel: "legacy-image-model",
      fallbackModel: "openai/gpt-image-1",
    })).toEqual(["legacy-image-model", "openai/gpt-image-1", "seedream-5-pro"])
  })
})
