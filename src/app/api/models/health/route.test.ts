import { beforeEach, describe, expect, it, vi } from "vitest"

const { resolveProviderConnectionConfig, checkTextModelHealth } = vi.hoisted(() => ({
  resolveProviderConnectionConfig: vi.fn(),
  checkTextModelHealth: vi.fn(),
}))

vi.mock("@/lib/server/provider-config", () => ({ resolveProviderConnectionConfig }))
vi.mock("@/lib/server/text-model-health", () => ({ checkTextModelHealth }))

import { POST } from "./route"

function request(body: unknown) {
  return new Request("http://localhost/api/models/health", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

describe("POST /api/models/health", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resolveProviderConnectionConfig.mockReturnValue({
      slot: "text",
      protocol: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "configured-model",
      secret: "server-secret",
    })
    checkTextModelHealth.mockResolvedValue({
      status: "available",
      checkedAt: "2026-08-28T08:00:00.000Z",
    })
  })

  it("checks one model using only a server-held connection", async () => {
    const response = await POST(request({
      connectionId: "91fe3762-e2b1-4819-a77b-07e3b4d15725",
      model: "candidate-model",
    }))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      status: "available",
      checkedAt: "2026-08-28T08:00:00.000Z",
    })
    expect(resolveProviderConnectionConfig).toHaveBeenCalledWith(
      "91fe3762-e2b1-4819-a77b-07e3b4d15725",
    )
    expect(checkTextModelHealth).toHaveBeenCalledWith(
      expect.objectContaining({ secret: "server-secret", slot: "text" }),
      "candidate-model",
    )
  })

  it("rejects browser-supplied provider coordinates and secrets", async () => {
    const response = await POST(request({
      connectionId: "91fe3762-e2b1-4819-a77b-07e3b4d15725",
      model: "candidate-model",
      baseUrl: "https://attacker.example/v1",
      apiKey: "browser-secret",
    }))

    expect(response.status).toBe(400)
    expect(checkTextModelHealth).not.toHaveBeenCalled()
  })

  it("does not test unknown or non-text connections", async () => {
    resolveProviderConnectionConfig.mockReturnValueOnce(null)
    const missing = await POST(request({
      connectionId: "91fe3762-e2b1-4819-a77b-07e3b4d15725",
      model: "candidate-model",
    }))
    expect(missing.status).toBe(404)

    resolveProviderConnectionConfig.mockReturnValueOnce({
      slot: "image",
      protocol: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "image-model",
      secret: "server-secret",
    })
    const image = await POST(request({
      connectionId: "91fe3762-e2b1-4819-a77b-07e3b4d15725",
      model: "candidate-model",
    }))
    expect(image.status).toBe(400)
    expect(checkTextModelHealth).not.toHaveBeenCalled()
  })
})
