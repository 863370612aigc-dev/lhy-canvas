import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  clearProviderConfig,
  activateProviderConnection,
  deleteProviderConnection,
  getProviderMetadata,
  listProviderConnections,
  resetProviderConnectionsForTests,
  resolveProviderConnectionConfig,
  resolveProviderConfig,
  setProviderConfig,
  upsertProviderConnection,
} from "./provider-config"

const connectionRoots: string[] = []

afterEach(() => {
  clearProviderConfig()
  resetProviderConnectionsForTests()
  vi.unstubAllEnvs()
})

afterEach(async () => {
  await Promise.all(connectionRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe("provider config", () => {
  it("requires project and location for project-scoped Vertex", () => {
    expect(() => setProviderConfig("image", {
      protocol: "vertex-project",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gemini-2.5-flash-image",
      secret: "vertex-project-secret",
    })).toThrow(/Project ID|项目/)

    expect(setProviderConfig("image", {
      protocol: "vertex-project",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gemini-2.5-flash-image",
      secret: "vertex-project-secret",
      projectId: "neat-gasket-504407-s6",
      location: "global",
    })).toMatchObject({
      protocol: "vertex-project",
      projectId: "neat-gasket-504407-s6",
      location: "global",
      configured: true,
    })
  })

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

  it("normalizes the Google Gemini API root to its official OpenAI-compatible base", () => {
    setProviderConfig("image", {
      protocol: "openai-compatible",
      baseUrl: "https://generativelanguage.googleapis.com",
      model: "gemini-3.1-flash-image",
      secret: "gemini-secret",
    })

    expect(resolveProviderConfig("image")?.baseUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta/openai"
    )
  })
})

describe("provider connection registry", () => {
  async function configureStore() {
    const root = await mkdtemp(join(tmpdir(), "lhy-provider-connections-"))
    connectionRoots.push(root)
    vi.stubEnv("LHY_PROVIDER_CONNECTIONS_PATH", join(root, "provider-connections.v1.enc.json"))
    vi.stubEnv("LHY_PROVIDER_VAULT_KEY_PATH", join(root, "provider-vault-key.dpapi"))
    vi.stubEnv("LHY_PROVIDER_VAULT_TEST_KEY", Buffer.alloc(32, 9).toString("base64"))
    resetProviderConnectionsForTests()
    return root
  }

  it("keeps multiple image connections and resolves only the active one", async () => {
    await configureStore()
    const google = upsertProviderConnection({
      name: "Google AI Studio",
      slot: "image",
      protocol: "openai-compatible",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: "gemini-3.1-flash-image",
      secret: "google-secret",
    })
    const openRouter = upsertProviderConnection({
      name: "OpenRouter",
      slot: "image",
      protocol: "openai-compatible",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "openai/gpt-5.4-image-2",
      secret: "openrouter-secret",
    })

    expect(listProviderConnections().connections).toHaveLength(2)
    expect(resolveProviderConfig("image")).toMatchObject({
      baseUrl: "https://openrouter.ai/api/v1",
      secret: "openrouter-secret",
    })

    activateProviderConnection("image", google.id)
    expect(resolveProviderConfig("image")).toMatchObject({
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: "gemini-3.1-flash-image",
      secret: "google-secret",
    })
    expect(listProviderConnections().activeBySlot.image).toBe(google.id)
    expect(openRouter.id).not.toBe(google.id)
  })

  it("resolves one connection by id for server-only health checks", async () => {
    await configureStore()
    const text = upsertProviderConnection({
      name: "Text Provider",
      slot: "text",
      protocol: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "configured-model",
      secret: "server-secret",
    })

    expect(resolveProviderConnectionConfig(text.id)).toMatchObject({
      slot: "text",
      baseUrl: "https://provider.example/v1",
      secret: "server-secret",
    })
    expect(resolveProviderConnectionConfig("00000000-0000-4000-8000-000000000000")).toBeNull()
  })

  it("reloads encrypted connections after an in-process restart without exposing secrets", async () => {
    const root = await configureStore()
    upsertProviderConnection({
      name: "Private image endpoint",
      slot: "image",
      protocol: "openai-compatible",
      baseUrl: "https://images.example/v1",
      model: "private-image-model",
      secret: "restart-secret",
    })

    const raw = await readFile(join(root, "provider-connections.v1.enc.json"), "utf8")
    expect(raw).not.toContain("restart-secret")
    expect(JSON.stringify(listProviderConnections())).not.toContain("restart-secret")

    resetProviderConnectionsForTests()
    expect(resolveProviderConfig("image")?.secret).toBe("restart-secret")
  })

  it("keeps an existing secret only when editing the same protocol and endpoint", async () => {
    await configureStore()
    const connection = upsertProviderConnection({
      name: "Provider A",
      slot: "image",
      protocol: "openai-compatible",
      baseUrl: "https://one.example/v1",
      model: "model-a",
      secret: "provider-a-secret",
    })

    upsertProviderConnection({
      id: connection.id,
      name: "Provider A renamed",
      slot: "image",
      protocol: "openai-compatible",
      baseUrl: "https://one.example/v1",
      model: "model-b",
      secret: "",
    })
    expect(resolveProviderConfig("image")?.secret).toBe("provider-a-secret")

    upsertProviderConnection({
      id: connection.id,
      name: "Provider B",
      slot: "image",
      protocol: "openai-compatible",
      baseUrl: "https://two.example/v1",
      model: "model-b",
      secret: "",
    })
    expect(resolveProviderConfig("image")?.secret).toBe("")
    expect(listProviderConnections().connections[0]).toMatchObject({ configured: false })
  })

  it("deletes one connection and promotes the remaining connection for that slot", async () => {
    await configureStore()
    const first = upsertProviderConnection({
      name: "First",
      slot: "image",
      protocol: "openai-compatible",
      baseUrl: "https://first.example/v1",
      model: "first-model",
      secret: "first-secret",
    })
    const second = upsertProviderConnection({
      name: "Second",
      slot: "image",
      protocol: "openai-compatible",
      baseUrl: "https://second.example/v1",
      model: "second-model",
      secret: "second-secret",
    })

    deleteProviderConnection(second.id)
    expect(listProviderConnections()).toMatchObject({
      activeBySlot: { image: first.id },
      connections: [expect.objectContaining({ id: first.id })],
    })
    expect(resolveProviderConfig("image")?.model).toBe("first-model")
  })
})
