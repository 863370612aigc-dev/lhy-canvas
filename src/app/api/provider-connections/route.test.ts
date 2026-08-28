import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { resetProviderConnectionsForTests } from "@/lib/server/provider-config"
import { DELETE, GET, PATCH, POST } from "./route"

let root = ""

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lhy-provider-api-"))
  vi.stubEnv("LHY_PROVIDER_CONNECTIONS_PATH", join(root, "connections.enc.json"))
  vi.stubEnv("LHY_PROVIDER_VAULT_KEY_PATH", join(root, "key.dpapi"))
  vi.stubEnv("LHY_PROVIDER_VAULT_TEST_KEY", Buffer.alloc(32, 3).toString("base64"))
  resetProviderConnectionsForTests()
})

afterEach(async () => {
  resetProviderConnectionsForTests()
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
})

function request(method: string, body?: unknown, url = "http://localhost/api/provider-connections") {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

const googleInput = {
  name: "Google AI Studio 图片",
  slot: "image",
  protocol: "openai-compatible",
  baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
  model: "gemini-3.1-flash-image",
  secret: "google-secret",
} as const

describe("/api/provider-connections", () => {
  it("creates and lists multiple connections without returning their keys", async () => {
    const created = await POST(request("POST", googleInput))
    expect(created.status).toBe(200)
    const connection = await created.json()
    expect(connection).toMatchObject({ name: "Google AI Studio 图片", configured: true })
    expect(JSON.stringify(connection)).not.toContain("google-secret")

    await POST(request("POST", {
      ...googleInput,
      name: "OpenRouter 图片",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "openai/gpt-5.4-image-2",
      secret: "openrouter-secret",
    }))
    const registry = await (await GET()).json()
    expect(registry.connections).toHaveLength(2)
    expect(JSON.stringify(registry)).not.toContain("google-secret")
    expect(JSON.stringify(registry)).not.toContain("openrouter-secret")
  })

  it("updates a connection without requiring the already saved key", async () => {
    const created = await (await POST(request("POST", googleInput))).json()
    const response = await POST(request("POST", {
      ...googleInput,
      id: created.id,
      name: "Google 主连接",
      model: "gemini-3-pro-image",
      secret: "",
    }))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      id: created.id,
      name: "Google 主连接",
      model: "gemini-3-pro-image",
      configured: true,
    })
  })

  it("activates and deletes exactly one connection", async () => {
    const google = await (await POST(request("POST", googleInput))).json()
    const other = await (await POST(request("POST", {
      ...googleInput,
      name: "Other",
      baseUrl: "https://other.example/v1",
      model: "other-model",
      secret: "other-secret",
    }))).json()

    const activated = await PATCH(request("PATCH", { slot: "image", connectionId: google.id }))
    expect(activated.status).toBe(200)
    expect((await (await GET()).json()).activeBySlot.image).toBe(google.id)

    const deleted = await DELETE(request("DELETE", undefined, `http://localhost/api/provider-connections?id=${other.id}`))
    expect(deleted.status).toBe(200)
    const registry = await deleted.json()
    expect(registry.connections.map((item: { id: string }) => item.id)).toEqual([google.id])
  })

  it("rejects cross-origin, non-JSON and unknown-field writes", async () => {
    const crossOrigin = await POST(new Request("http://localhost/api/provider-connections", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://attacker.example" },
      body: JSON.stringify(googleInput),
    }))
    expect(crossOrigin.status).toBe(403)

    const text = await POST(new Request("http://localhost/api/provider-connections", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "secret",
    }))
    expect(text.status).toBe(415)

    const unknown = await POST(request("POST", { ...googleInput, apiKey: "browser-copy" }))
    expect(unknown.status).toBe(400)
  })
})

