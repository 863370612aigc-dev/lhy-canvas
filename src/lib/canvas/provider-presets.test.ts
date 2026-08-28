import { describe, expect, it } from "vitest"

import { getProviderPresetsForSlot } from "./provider-presets"

describe("provider presets", () => {
  it("separates project-scoped Vertex from Vertex Express", () => {
    expect(getProviderPresetsForSlot("image").find((item) => item.id === "google-vertex-project")).toMatchObject({
      label: "Google Vertex（项目 API Key）",
      protocol: "vertex-project",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gemini-2.5-flash-image",
    })
    expect(getProviderPresetsForSlot("image").find((item) => item.id === "google-vertex-express")).toMatchObject({
      label: "Google Vertex Express",
      protocol: "vertex-express",
    })
  })

  it("uses the current Vertex defaults for every generation slot", () => {
    expect(getProviderPresetsForSlot("text").find((item) => item.id === "google-vertex-express")).toMatchObject({ model: "gemini-3.5-flash", protocol: "vertex-express" })
    expect(getProviderPresetsForSlot("image").find((item) => item.id === "google-vertex-express")).toMatchObject({ model: "gemini-3.1-flash-image" })
    expect(getProviderPresetsForSlot("video").find((item) => item.id === "google-vertex-express")).toMatchObject({ model: "veo-3.1-generate-001" })
  })

  it("offers Google AI Studio with the official OpenAI-compatible base and Gemini defaults", () => {
    expect(getProviderPresetsForSlot("text").find((item) => item.id === "google-ai-studio")).toMatchObject({
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: "gemini-3.7-flash",
      protocol: "openai-compatible",
    })
    expect(getProviderPresetsForSlot("image").find((item) => item.id === "google-ai-studio")).toMatchObject({
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: "gemini-2.5-flash-image",
    })
    expect(getProviderPresetsForSlot("video").find((item) => item.id === "google-ai-studio")).toMatchObject({
      model: "veo-3.1-generate-preview",
    })
  })

  it("covers Claude, DeepSeek, OpenAI-compatible and Volcano entry points", () => {
    const ids = getProviderPresetsForSlot("text").map((item) => item.id)
    expect(ids).toEqual(expect.arrayContaining(["anthropic", "deepseek", "openrouter", "volcengine", "custom"]))
    expect(getProviderPresetsForSlot("text").find((item) => item.id === "anthropic")?.protocol).toBe("anthropic")
    expect(getProviderPresetsForSlot("text").find((item) => item.id === "deepseek")?.model).toBe("deepseek-chat")
  })

  it("lists each video vendor as a separate connection preset", () => {
    const presets = getProviderPresetsForSlot("video")
    expect(presets.map((item) => item.id)).toEqual(expect.arrayContaining([
      "google-vertex-express",
      "volcengine",
      "minimax",
      "dashscope-wan",
      "kling",
    ]))
    expect(presets.map((item) => item.id)).not.toContain("google-vertex-project")
    expect(presets.find((item) => item.id === "minimax")).toMatchObject({
      baseUrl: "https://api.minimax.io/v1",
      model: "MiniMax-Hailuo-2.3",
    })
    expect(presets.find((item) => item.id === "dashscope-wan")).toMatchObject({
      baseUrl: "https://dashscope.aliyuncs.com/api/v1",
      model: "wan2.7-t2v-2026-06-12",
    })
    expect(presets.find((item) => item.id === "kling")?.description).toMatch(/需单独连接|不可用/)
  })
})
