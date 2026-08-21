import { describe, expect, it } from "vitest"

import { resolveVideoGenerationProvider } from "./index"

describe("video generation provider registry", () => {
  it("resolves Ark Seedance from Volcengine base URL", () => {
    const provider = resolveVideoGenerationProvider({
      videoBaseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      videoModel: "doubao-seedance-2-0-260128",
    })

    expect(provider.id).toBe("ark-seedance")
  })

  it("does not route an unknown endpoint from a Seedance-like model name alone", () => {
    const provider = resolveVideoGenerationProvider({
      videoBaseUrl: "https://example.com/api/v1",
      videoModel: "doubao-seedance-2-0-260128",
    })

    expect(provider.id).toBe("unavailable")
  })

  it("resolves Kling to an unavailable provider instead of guessing an API", async () => {
    const provider = resolveVideoGenerationProvider({
      videoBaseUrl: "https://example.com/video",
      videoModel: "kling-v2.6",
    })

    expect(provider.id).toBe("kling")
    await expect(provider.generate({ videoModel: "kling-v2.6" })).rejects.toThrow(/协议未确认|不可用/)
  })

  it("resolves MiniMax and Wan to their dedicated adapters", () => {
    expect(resolveVideoGenerationProvider({
      videoBaseUrl: "https://api.minimax.io/v1",
      videoModel: "MiniMax-Hailuo-2.3-Fast",
    }).id).toBe("minimax")
    expect(resolveVideoGenerationProvider({
      videoBaseUrl: "https://dashscope.aliyuncs.com/api/v1",
      videoModel: "wan2.7-i2v-2026-04-25",
    }).id).toBe("dashscope-wan")
  })

  it("does not route an unknown vendor to Vertex by default", async () => {
    const provider = resolveVideoGenerationProvider({
      videoBaseUrl: "https://unknown.example/video",
      videoModel: "vendor-private-video-model",
    })

    expect(provider.id).toBe("unavailable")
    await expect(provider.generate({ videoModel: "vendor-private-video-model" })).rejects.toThrow(/厂商|配置/)
  })

  it("requires an explicit provider override to match the server endpoint", () => {
    const provider = resolveVideoGenerationProvider({
      provider: "ark-seedance",
      videoBaseUrl: "https://unknown.example/v1",
      videoModel: "vendor-private-video-model",
    })

    expect(provider.id).toBe("unavailable")
  })

  it.each([
    "https://attacker.example/ark.cn",
    "https://attacker.example/api.minimax.io",
    "https://attacker.example/dashscope.aliyuncs.com",
    "https://attacker.example/aiplatform.googleapis.com",
  ])("matches provider hosts, never misleading URL paths: %s", (videoBaseUrl) => {
    expect(resolveVideoGenerationProvider({
      videoBaseUrl,
      videoModel: "vendor-private-video-model",
    }).id).toBe("unavailable")
  })

  it.each([
    "http://ark.cn-beijing.volces.com/api/v3",
    "http://api.minimax.io/v1",
    "http://dashscope.aliyuncs.com/api/v1",
    "http://aiplatform.googleapis.com",
  ])("never sends cloud credentials over plaintext HTTP: %s", (videoBaseUrl) => {
    expect(resolveVideoGenerationProvider({ videoBaseUrl, videoModel: "model" }).id).toBe("unavailable")
  })
})
