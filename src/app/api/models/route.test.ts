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
  it("verifies Vertex Express with countTokens and returns the curated image catalog", async () => {
    setProviderConfig("image", { protocol: "vertex-express", baseUrl: "https://us-central1-aiplatform.googleapis.com", model: "gemini-2.5-flash-image", secret: "server-secret" })
    globalThis.fetch = vi.fn().mockResolvedValueOnce(Response.json({ totalTokens: 1 }))
    const response = await POST(request({ slot: "image", protocol: "vertex-express" }))
    expect(response.status).toBe(200)
    const payload = await response.json()
    expect(payload).toMatchObject({
      discovery: "verified",
      models: expect.arrayContaining([
        "gemini-2.5-flash-image",
        "gemini-3.1-flash-image",
      ]),
    })
    const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe("https://us-central1-aiplatform.googleapis.com/v1beta1/publishers/google/models/gemini-2.5-flash:countTokens")
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "x-goog-api-key": "server-secret" },
    })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      contents: [{ role: "user", parts: [{ text: "连接测试" }] }],
    })
  })

  it("verifies a project-scoped Vertex connection through its project and location path", async () => {
    setProviderConfig("image", {
      protocol: "vertex-project",
      baseUrl: "https://aiplatform.googleapis.com",
      projectId: "neat-gasket-504407-s6",
      location: "global",
      model: "gemini-2.5-flash-image",
      secret: "server-secret",
    })
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ totalTokens: 1 }))
    globalThis.fetch = fetchMock

    const response = await POST(request({ slot: "image", protocol: "vertex-project" }))

    expect(response.status).toBe(200)
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://aiplatform.googleapis.com/v1/projects/neat-gasket-504407-s6/locations/global/publishers/google/models/gemini-2.5-flash:countTokens",
    )
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ "x-goog-api-key": "server-secret" })
  })

  it("reports Vertex verification rejection instead of presenting suggestions as a successful pull", async () => {
    setProviderConfig("image", { protocol: "vertex-express", baseUrl: "https://aiplatform.googleapis.com", model: "gemini-3.1-flash-image", secret: "server-secret" })
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({
      error: {
        message: "Agent Platform API has not been used in project 123 before or it is disabled.",
        details: [{ reason: "SERVICE_DISABLED", metadata: { service: "aiplatform.googleapis.com" } }],
      },
    }, { status: 403 }))

    const response = await POST(request({ slot: "image", protocol: "vertex-express" }))
    const payload = await response.json()

    expect(response.status).toBe(502)
    expect(payload.error).toContain("密钥所属项目尚未启用 Vertex AI API")
    expect(payload.models).toBeUndefined()
  })

  it("offers the current Vertex Veo 3.1 family including Lite", async () => {
    setProviderConfig("video", {
      protocol: "vertex-express",
      baseUrl: "https://us-central1-aiplatform.googleapis.com",
      model: "veo-3.1-generate-001",
      secret: "server-secret",
    })
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ totalTokens: 1 }))

    const response = await POST(request({ slot: "video", protocol: "vertex-express" }))
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.models).toEqual(expect.arrayContaining([
      "veo-3.1-generate-001",
      "veo-3.1-fast-generate-001",
      "veo-3.1-lite-generate-001",
    ]))
    expect(payload.discovery).toBe("verified")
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

  it("pulls future Gemini models from the Google AI Studio compatibility directory", async () => {
    setProviderConfig("image", {
      protocol: "openai-compatible",
      baseUrl: "https://generativelanguage.googleapis.com",
      model: "gemini-3.1-flash-image",
      secret: "gemini-secret",
    })
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({
      data: [{ id: "gemini-3.1-flash-image" }, { id: "gemini-4-image-preview" }],
    }))

    const response = await POST(request({ slot: "image", protocol: "openai-compatible" }))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      models: expect.arrayContaining(["gemini-3.1-flash-image", "gemini-4-image-preview"]),
      discovery: "remote",
    })
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://generativelanguage.googleapis.com/v1beta/openai/models",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer gemini-secret" }),
      }),
    )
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
