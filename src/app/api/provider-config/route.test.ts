import { afterEach, describe, expect, it } from "vitest"

import { DELETE, GET, POST } from "./route"
import { clearProviderConfig } from "@/lib/server/provider-config"

afterEach(() => clearProviderConfig())

const request = (method: string, body?: unknown) =>
  new Request("http://localhost/api/provider-config", {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

const crossOriginRequest = (contentType = "application/json") =>
  new Request("http://localhost/api/provider-config", {
    method: "POST",
    headers: {
      "Content-Type": contentType,
      Origin: "https://attacker.example",
    },
    body: JSON.stringify({
      slot: "text",
      protocol: "openai-compatible",
      baseUrl: "https://attacker.example/v1",
      model: "stolen-model",
      secret: "",
    }),
  })

describe("/api/provider-config", () => {
  it("saves one slot and never returns its secret", async () => {
    const response = await POST(
      request("POST", {
        slot: "text",
        protocol: "openai-compatible",
        baseUrl: "https://provider.example/v1",
        model: "text-model",
        secret: "secret-value",
      })
    )
    expect(response.status).toBe(200)
    const payload = await response.json()
    expect(payload).toMatchObject({ slot: "text", configured: true, model: "text-model" })
    expect(JSON.stringify(payload)).not.toContain("secret-value")
  })

  it("deletes only the requested slot", async () => {
    await POST(request("POST", { slot: "text", protocol: "openai-compatible", baseUrl: "https://example.com/v1", model: "m", secret: "s" }))
    const response = await DELETE(new Request("http://localhost/api/provider-config?slot=text", { method: "DELETE" }))
    expect(response.status).toBe(200)
    expect((await GET()).status).toBe(200)
    expect(await (await GET()).json()).toEqual(expect.arrayContaining([expect.objectContaining({ slot: "text", configured: false })]))
  })

  it("rejects cross-origin configuration writes", async () => {
    const response = await POST(crossOriginRequest())

    expect(response.status).toBe(403)
  })

  it("requires JSON for configuration writes", async () => {
    const response = await POST(
      new Request("http://localhost/api/provider-config", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "not-json",
      })
    )

    expect(response.status).toBe(415)
  })

  it("rejects unknown configuration fields", async () => {
    const response = await POST(
      request("POST", {
        slot: "text",
        protocol: "openai-compatible",
        baseUrl: "https://provider.example/v1",
        model: "text-model",
        secret: "server-secret",
        apiKey: "browser-secret",
      })
    )

    expect(response.status).toBe(400)
  })

  it("rejects cross-origin deletes", async () => {
    const response = await DELETE(
      new Request("http://localhost/api/provider-config?slot=text", {
        method: "DELETE",
        headers: { Origin: "https://attacker.example" },
      })
    )

    expect(response.status).toBe(403)
  })
})
