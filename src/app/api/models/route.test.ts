import { afterEach, describe, expect, it, vi } from "vitest"

import { POST } from "./route"
import { clearProviderConfig, setProviderConfig } from "@/lib/server/provider-config"

const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch; clearProviderConfig(); vi.restoreAllMocks() })
const request = (body: unknown) => new Request("http://localhost/api/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })

describe("POST /api/models", () => {
  it("discovers OpenAI-compatible models using server-side credentials", async () => {
    setProviderConfig("text", { protocol: "openai-compatible", baseUrl: "https://provider.example/v1", model: "configured", secret: "server-secret" })
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ data: [{ id: "z-video" }, { id: "a-image" }] }))
    const response = await POST(request({ slot: "text", protocol: "openai-compatible" }))
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ discovery: "remote", models: ["a-image", "configured", "gpt-4o-mini", "Qwen/Qwen3-8B", "z-video"] })
    const [url, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(url).toBe("https://provider.example/v1/models")
    expect(init.headers.Authorization).toBe("Bearer server-secret")
  })
  it("does not call Vertex discovery endpoint and does not accept a browser key", async () => {
    setProviderConfig("image", { protocol: "vertex-express", baseUrl: "https://us-central1-aiplatform.googleapis.com", model: "gemini-2.5-flash-image", secret: "server-secret" })
    globalThis.fetch = vi.fn()
    const response = await POST(request({ slot: "image", protocol: "vertex-express" }))
    expect(response.status).toBe(200)
    const payload = await response.json()
    expect(payload).toMatchObject({
      discovery: "manual",
      models: expect.arrayContaining([
        "gemini-3.1-flash-image",
        "gemini-3.1-flash-lite-image",
        "gemini-3-pro-image",
      ]),
    })
    expect(payload.models.some((model: string) => model.startsWith("imagen-"))).toBe(false)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("offers the current Vertex Veo 3.1 family including Lite", async () => {
    setProviderConfig("video", {
      protocol: "vertex-express",
      baseUrl: "https://us-central1-aiplatform.googleapis.com",
      model: "veo-3.1-generate-001",
      secret: "server-secret",
    })
    globalThis.fetch = vi.fn()

    const response = await POST(request({ slot: "video", protocol: "vertex-express" }))
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.models).toEqual(expect.arrayContaining([
      "veo-3.1-generate-001",
      "veo-3.1-fast-generate-001",
      "veo-3.1-lite-generate-001",
    ]))
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("uses a safe manual catalog for Anthropic without guessing a models endpoint", async () => {
    setProviderConfig("text", { protocol: "anthropic", baseUrl: "https://api.anthropic.com", model: "claude-sonnet-4-20250514", secret: "server-secret" })
    globalThis.fetch = vi.fn()

    const response = await POST(request({ slot: "text", protocol: "anthropic" }))

    expect(response.status).toBe(200)
    const payload = await response.json()
    expect(payload.discovery).toBe("manual")
    expect(payload.models).toContain("claude-sonnet-4-20250514")
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("rejects browser-supplied credentials", async () => {
    const response = await POST(
      request({ slot: "text", protocol: "openai-compatible", apiKey: "browser-secret" })
    )

    expect(response.status).toBe(400)
  })

  it("returns multiple connection-scoped Seedance suggestions for a Volcano video connection", async () => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "seedance-2.5",
      secret: "volcano-secret",
    })
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ data: [] }))

    const response = await POST(request({ slot: "video", protocol: "openai-compatible" }))
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.models).toEqual(expect.arrayContaining([
      "doubao-seedance-1-5-pro-251215",
      "seedance-2.5",
    ]))
    expect(payload.models.length).toBeGreaterThan(1)
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://ark.cn-beijing.volces.com/api/v3/models",
      expect.any(Object),
    )
  })

  it("keeps MiniMax discovery manual because its official API has no models endpoint", async () => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://api.minimax.io/v1",
      model: "MiniMax-Hailuo-2.3",
      secret: "minimax-secret",
    })
    globalThis.fetch = vi.fn()

    const response = await POST(request({ slot: "video", protocol: "openai-compatible" }))
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.discovery).toBe("manual")
    expect(payload.models).toEqual(expect.arrayContaining(["MiniMax-Hailuo-2.3", "MiniMax-Hailuo-2.3-Fast", "MiniMax-Hailuo-02"]))
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
})
