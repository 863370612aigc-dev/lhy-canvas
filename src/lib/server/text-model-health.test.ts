import { describe, expect, it, vi } from "vitest"

import { checkTextModelHealth } from "./text-model-health"
import type { ProviderConfig } from "./provider-config"

const baseConnection: ProviderConfig = {
  slot: "text",
  protocol: "openai-compatible",
  baseUrl: "https://provider.example/v1",
  model: "configured-model",
  secret: "server-secret",
}

describe("checkTextModelHealth", () => {
  it("marks an OpenAI-compatible model available only after non-empty inference", async () => {
    const fetchImpl = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => Response.json({
      choices: [{ message: { content: "OK" } }],
    }))

    await expect(checkTextModelHealth(baseConnection, "candidate-model", {
      fetchImpl,
      now: () => "2026-08-28T08:00:00.000Z",
    })).resolves.toEqual({
      status: "available",
      checkedAt: "2026-08-28T08:00:00.000Z",
    })
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://provider.example/v1/chat/completions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer server-secret" }),
      }),
    )
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toEqual({
      model: "candidate-model",
      messages: [{ role: "user", content: "Reply with OK." }],
    })
  })

  it("returns a sanitized HTTP code without exposing upstream response bodies", async () => {
    const fetchImpl = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => new Response("server-secret private detail", { status: 503 }))

    await expect(checkTextModelHealth(baseConnection, "candidate-model", {
      fetchImpl,
      now: () => "2026-08-28T08:00:00.000Z",
    })).resolves.toEqual({
      status: "unavailable",
      checkedAt: "2026-08-28T08:00:00.000Z",
      errorCode: "HTTP_503",
      message: "模型推理失败（HTTP 503）",
    })
  })

  it("rejects a successful response with no generated text", async () => {
    const fetchImpl = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => Response.json({ choices: [{ message: { content: "" } }] }))

    await expect(checkTextModelHealth(baseConnection, "candidate-model", {
      fetchImpl,
      now: () => "2026-08-28T08:00:00.000Z",
    })).resolves.toMatchObject({
      status: "unavailable",
      errorCode: "EMPTY_RESPONSE",
    })
  })

  it("uses Anthropic Messages for an Anthropic connection", async () => {
    const fetchImpl = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => Response.json({ content: [{ type: "text", text: "OK" }] }))

    const result = await checkTextModelHealth({
      ...baseConnection,
      protocol: "anthropic",
      baseUrl: "https://api.anthropic.com",
      model: "claude-sonnet-4-20250514",
    }, "claude-sonnet-4-20250514", { fetchImpl })

    expect(result.status).toBe("available")
    expect(fetchImpl.mock.calls[0][0]).toBe("https://api.anthropic.com/v1/messages")
    expect(fetchImpl.mock.calls[0][1]?.headers).toMatchObject({
      "x-api-key": "server-secret",
      "anthropic-version": "2023-06-01",
    })
  })

  it("uses generateContent and parses text for Vertex Express", async () => {
    const fetchImpl = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => Response.json({
      candidates: [{ content: { parts: [{ text: "OK" }] } }],
    }))

    const result = await checkTextModelHealth({
      ...baseConnection,
      protocol: "vertex-express",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gemini-2.5-flash",
    }, "gemini-2.5-flash", { fetchImpl })

    expect(result.status).toBe("available")
    expect(fetchImpl.mock.calls[0][0]).toBe(
      "https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-2.5-flash:generateContent",
    )
  })

  it("returns TIMEOUT when the provider request aborts", async () => {
    const fetchImpl = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => {
      throw new DOMException("aborted", "AbortError")
    })

    await expect(checkTextModelHealth(baseConnection, "candidate-model", {
      fetchImpl,
      now: () => "2026-08-28T08:00:00.000Z",
    })).resolves.toMatchObject({
      status: "unavailable",
      errorCode: "TIMEOUT",
    })
  })
})
