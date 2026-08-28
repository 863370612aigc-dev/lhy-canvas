/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it } from "vitest"

import {
  clearApiConfig,
  DEFAULT_API_CONFIG,
  maskApiKey,
  normalizeImageModelName,
  parseApiConfig,
  readApiConfigFromSession,
  saveApiConfigToSession,
} from "./api-config"

describe("api config", () => {
  beforeEach(() => {
    clearApiConfig()
    window.localStorage.clear()
    window.sessionStorage.clear()
  })
  it("falls back to defaults for empty or invalid config", () => {
    expect(parseApiConfig(null)).toEqual(DEFAULT_API_CONFIG)
    expect(parseApiConfig("{broken")).toEqual(DEFAULT_API_CONFIG)
    expect(DEFAULT_API_CONFIG.model).toBe("")
  })

  it("parses partial saved config safely", () => {
    expect(parseApiConfig(JSON.stringify({ baseUrl: "https://example.com/v1" }))).toEqual({
      ...DEFAULT_API_CONFIG,
      baseUrl: "https://example.com/v1",
    })
  })

  it("parses video generation config separately from image config", () => {
    expect(
      parseApiConfig(
        JSON.stringify({
          baseUrl: "https://image.example.com/v1",
          apiKey: "sk-image",
          model: "gpt-image-1",
          videoBaseUrl: "https://video.example.com/v1",
          videoApiKey: "sk-video",
          videoModel: "kling-v2.1",
        })
      )
    ).toEqual({
      ...DEFAULT_API_CONFIG,
      baseUrl: "https://image.example.com/v1",
      apiKey: "",
      model: "gpt-image-1",
      videoBaseUrl: "https://video.example.com/v1",
      videoApiKey: "",
      videoModel: "kling-v2.1",
    })
  })

  it("drops every legacy browser-stored secret while preserving public provider metadata", () => {
    window.sessionStorage.setItem(
      "asui-ai-canvas:api-config",
      JSON.stringify({
          textProvider: "vertex-express",
          textBaseUrl: "https://aiplatform.googleapis.com",
          textApiKey: "must-not-survive",
          apiKey: "must-not-survive",
          videoApiKey: "must-not-survive",
          textConfigured: true,
      })
    )

    expect(readApiConfigFromSession()).toMatchObject({
      textProvider: "vertex-express",
      textBaseUrl: "https://aiplatform.googleapis.com",
      textApiKey: "",
      apiKey: "",
      videoApiKey: "",
      textConfigured: false,
    })
    expect(window.sessionStorage.getItem("asui-ai-canvas:api-config")).not.toContain("must-not-survive")
  })

  it("never serializes credentials into browser storage", () => {
    saveApiConfigToSession({
      ...DEFAULT_API_CONFIG,
      textApiKey: "text-secret",
      apiKey: "image-secret",
      videoApiKey: "video-secret",
    })

    const saved = window.sessionStorage.getItem("asui-ai-canvas:api-config") ?? ""
    expect(saved).not.toContain("text-secret")
    expect(saved).not.toContain("image-secret")
    expect(saved).not.toContain("video-secret")
    expect(JSON.parse(saved)).toMatchObject({ textApiKey: "", apiKey: "", videoApiKey: "" })
  })

  it("preserves active provider connection ids for connection-scoped model catalogs", () => {
    const parsed = parseApiConfig(JSON.stringify({
      textConnectionId: "text-connection",
      imageConnectionId: "image-connection",
      videoConnectionId: "video-connection",
    }))

    expect(parsed).toMatchObject({
      textConnectionId: "text-connection",
      imageConnectionId: "image-connection",
      videoConnectionId: "video-connection",
    })
  })

  it("keeps server readiness only in page memory so reloads cannot trust a dead process", () => {
    saveApiConfigToSession({
      ...DEFAULT_API_CONFIG,
      textConfigured: true,
      imageConfigured: true,
      videoConfigured: true,
    })

    expect(readApiConfigFromSession()).toMatchObject({
      textConfigured: true,
      imageConfigured: true,
      videoConfigured: true,
    })
    expect(parseApiConfig(window.sessionStorage.getItem("asui-ai-canvas:api-config"))).toMatchObject({
      textConfigured: false,
      imageConfigured: false,
      videoConfigured: false,
    })
  })

  it("masks saved API keys", () => {
    expect(maskApiKey("")).toBe("未配置")
    expect(maskApiKey("short")).toBe("已配置")
    expect(maskApiKey("sk-1234567890")).toBe("sk-1••••7890")
  })

  it("repairs an image model accidentally appended to the previous value", () => {
    expect(normalizeImageModelName("gpt-imagegpt-5.4-image-2-1")).toBe(
      "openai/gpt-5.4-image-2"
    )
    expect(
      parseApiConfig(
        JSON.stringify({ model: "gpt-imagegpt-5.4-image-2-1" })
      ).model
    ).toBe("openai/gpt-5.4-image-2")
  })
})
