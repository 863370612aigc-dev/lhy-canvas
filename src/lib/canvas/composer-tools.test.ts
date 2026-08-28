import { describe, expect, it } from "vitest"

import {
  COMPOSER_TOOL_COMING_SOON_REASON,
  COMPOSER_TOOL_NO_EDIT_REASON,
  COMPOSER_TOOL_NO_RESULT_REASON,
  COMPOSER_TOOL_NO_VIDEO_MARK_REASON,
  COMPOSER_TOOL_UNKNOWN_MODEL_REASON,
  buildComposerTools,
} from "./composer-tools"

const toolsFor = (input: Parameters<typeof buildComposerTools>[0]) =>
  new Map(buildComposerTools(input).map((tool) => [tool.id, tool]))

describe("composer tool chips", () => {
  it("always offers the row, whatever the model can do", () => {
    const ids = buildComposerTools({
      slot: "image",
      modelId: "something-unlisted",
      hasResult: false,
    }).map((tool) => tool.id)

    expect(ids).toEqual(["reference", "annotate", "style"])
  })

  it("lets material be attached to any model", () => {
    const tools = toolsFor({ slot: "video", modelId: "unlisted", hasResult: false })

    expect(tools.get("reference")?.available).toBe(true)
  })

  it("waits for a result before offering to mark on it", () => {
    const tools = toolsFor({
      slot: "image",
      modelId: "gemini-3-pro-image",
      hasResult: false,
    })

    expect(tools.get("annotate")?.available).toBe(false)
    expect(tools.get("annotate")?.reason).toBe(COMPOSER_TOOL_NO_RESULT_REASON)
  })

  it("offers marking once an editing model has something to edit", () => {
    const tools = toolsFor({
      slot: "image",
      modelId: "gemini-3-pro-image",
      hasResult: true,
    })

    expect(tools.get("annotate")?.available).toBe(true)
    expect(tools.get("annotate")?.reason).toBeUndefined()
  })

  it("names the model as the blocker when it cannot edit", () => {
    const tools = toolsFor({ slot: "image", modelId: "veo-2", hasResult: true })

    expect(tools.get("annotate")?.reason).toBe(COMPOSER_TOOL_NO_EDIT_REASON)
  })

  it("refuses to guess an unlisted model's editing ability", () => {
    const tools = toolsFor({ slot: "image", modelId: "mystery-1", hasResult: true })

    expect(tools.get("annotate")?.available).toBe(false)
    expect(tools.get("annotate")?.reason).toBe(COMPOSER_TOOL_UNKNOWN_MODEL_REASON)
  })

  it("has nothing for a video node to mark on", () => {
    const tools = toolsFor({
      slot: "video",
      modelId: "gemini-3-pro-image",
      hasResult: true,
    })

    expect(tools.get("annotate")?.reason).toBe(COMPOSER_TOOL_NO_VIDEO_MARK_REASON)
  })

  it("keeps the style chip listed while it is unbuilt", () => {
    const tools = toolsFor({ slot: "image", modelId: "veo-2", hasResult: true })

    expect(tools.get("style")?.available).toBe(false)
    expect(tools.get("style")?.reason).toBe(COMPOSER_TOOL_COMING_SOON_REASON)
  })
})
