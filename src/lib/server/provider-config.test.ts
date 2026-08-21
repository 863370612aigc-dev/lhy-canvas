import { afterEach, describe, expect, it, vi } from "vitest"

import {
  clearProviderConfig,
  getProviderMetadata,
  resolveProviderConfig,
  setProviderConfig,
} from "./provider-config"

afterEach(() => {
  clearProviderConfig()
  vi.unstubAllEnvs()
})

describe("provider config", () => {
  it("stores a secret server-side but exposes only public metadata", () => {
    setProviderConfig("text", {
      protocol: "openai-compatible",
      baseUrl: "https://provider.example/v1/",
      model: "text-model",
      secret: "server-secret",
    })

    expect(getProviderMetadata("text")).toEqual({
      slot: "text",
      protocol: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "text-model",
      configured: true,
    })
    expect(JSON.stringify(getProviderMetadata("text"))).not.toContain("server-secret")
    const resolved = resolveProviderConfig("text")
    expect(resolved?.secret).toBe("server-secret")
  })

  it("normalizes surrounding whitespace before a secret reaches adapters", () => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://api.minimax.io/v1",
      model: "MiniMax-Hailuo-2.3",
      secret: "  server-secret  ",
    })
    expect(resolveProviderConfig("video")?.secret).toBe("server-secret")
  })

  it("uses environment values only when no process config exists", () => {
    vi.stubEnv("LHY_PROVIDER_IMAGE_PROTOCOL", "vertex-express")
    vi.stubEnv("LHY_PROVIDER_IMAGE_BASE_URL", "https://us-central1-aiplatform.googleapis.com")
    vi.stubEnv("LHY_PROVIDER_IMAGE_MODEL", "imagen-env")
    vi.stubEnv("LHY_PROVIDER_IMAGE_SECRET", "env-secret")

    expect(resolveProviderConfig("image")).toMatchObject({
      protocol: "vertex-express",
      model: "imagen-env",
      secret: "env-secret",
    })
  })

  it("keeps the existing server secret when public metadata is updated", () => {
    setProviderConfig("text", {
      protocol: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "old-model",
      secret: "server-secret",
    })

    setProviderConfig("text", {
      protocol: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "new-model",
      secret: "",
    })

    expect(resolveProviderConfig("text")).toMatchObject({
      model: "new-model",
      secret: "server-secret",
    })
  })

  it("does not carry a secret to a different endpoint or protocol", () => {
    setProviderConfig("text", {
      protocol: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "old-model",
      secret: "server-secret",
    })

    setProviderConfig("text", {
      protocol: "openai-compatible",
      baseUrl: "https://attacker.example/v1",
      model: "new-model",
      secret: "",
    })

    expect(resolveProviderConfig("text")).toMatchObject({
      baseUrl: "https://attacker.example/v1",
      model: "new-model",
      secret: "",
    })
    expect(getProviderMetadata("text").configured).toBe(false)
  })

  it("does not report a keyless remote Vertex configuration as ready", () => {
    setProviderConfig("text", {
      protocol: "vertex-express",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gemini-2.5-flash",
      secret: "",
    })

    expect(getProviderMetadata("text").configured).toBe(false)
  })

  it("does not report an unsupported keyless local configuration as ready", () => {
    setProviderConfig("image", {
      protocol: "openai-compatible",
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "local-image-model",
      secret: "",
    })

    expect(getProviderMetadata("image").configured).toBe(false)
  })

  it("accepts Anthropic Messages as a first-class protocol", () => {
    setProviderConfig("text", {
      protocol: "anthropic",
      baseUrl: "https://api.anthropic.com",
      model: "claude-sonnet-4-20250514",
      secret: "anthropic-secret",
    })

    expect(getProviderMetadata("text")).toMatchObject({
      protocol: "anthropic",
      baseUrl: "https://api.anthropic.com",
      configured: true,
    })
  })

  it("rejects models that cannot run in the selected Vertex slot", () => {
    expect(() => setProviderConfig("text", {
      protocol: "vertex-express",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gpt-4.1-mini",
      secret: "vertex-secret",
    })).toThrow(/Gemini/)
    expect(() => setProviderConfig("video", {
      protocol: "vertex-express",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gemini-3.5-flash",
      secret: "vertex-secret",
    })).toThrow(/Veo/)
  })

  it.each([
    ["vertex-express", "https://example.com", "Vertex Base URL 不正确"],
    ["openai-compatible", "https://user:pass@example.com/v1", "Base URL 不正确"],
    ["openai-compatible", "http://provider.example/v1", "远程 Provider 必须使用 HTTPS"],
  ] as const)("rejects unsafe Base URLs", (protocol, baseUrl, message) => {
    expect(() =>
      setProviderConfig("image", {
        protocol,
        baseUrl,
        model: "model",
        secret: "secret",
      })
    ).toThrow(message)
  })

  it("allows HTTP only for an explicit loopback development provider", () => {
    expect(() => setProviderConfig("text", {
      protocol: "openai-compatible",
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "local-model",
      secret: "",
    })).not.toThrow()
  })
})
