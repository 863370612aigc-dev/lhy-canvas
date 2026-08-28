/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it } from "vitest"

import {
  MODEL_CATALOG_SESSION_KEY,
  clearConnectionModelHealth,
  classifyModelId,
  listCatalogModels,
  mergeDiscoveredModels,
  parseModelCatalog,
  readModelCatalogFromSession,
  saveModelCatalogToSession,
  setCatalogEntryClassification,
  setCatalogEntryHealth,
  VIDEO_MODEL_CATALOG,
} from "./model-catalog"

describe("model catalog", () => {
  beforeEach(() => {
    window.sessionStorage.clear()
  })

  it("provides an explicit per-vendor video directory without claiming one key is universal", () => {
    expect(VIDEO_MODEL_CATALOG.map((entry) => entry.providerId)).toEqual([
      "google-vertex",
      "volcengine-ark",
      "minimax",
      "dashscope-wan",
      "kling",
    ])
    expect(VIDEO_MODEL_CATALOG.find((entry) => entry.providerId === "kling")).toMatchObject({
      availability: "needs-connection",
      adapter: "unavailable",
    })
    expect(VIDEO_MODEL_CATALOG.find((entry) => entry.providerId === "minimax")).toMatchObject({
      availability: "available",
      adapter: "implemented",
      models: ["MiniMax-Hailuo-2.3", "MiniMax-Hailuo-2.3-Fast", "MiniMax-Hailuo-02"],
    })
    expect(VIDEO_MODEL_CATALOG.find((entry) => entry.providerId === "dashscope-wan")).toMatchObject({
      availability: "available",
      adapter: "implemented",
      models: ["wan2.7-t2v-2026-06-12", "wan2.7-i2v-2026-04-25"],
    })
    expect(VIDEO_MODEL_CATALOG.find((entry) => entry.providerId === "google-vertex")).toMatchObject({
      models: ["veo-3.1-generate-001", "veo-3.1-fast-generate-001", "veo-3.1-lite-generate-001"],
    })
    expect(VIDEO_MODEL_CATALOG.every((entry) => entry.requiresDedicatedConnection)).toBe(true)
  })

  it.each([
    ["openai/gpt-image-1", ["image"], "high"],
    ["black-forest-labs/flux-1.1-pro", ["image"], "high"],
    ["doubao-seedance-1-5-pro", ["video"], "high"],
    ["kling-v2.1-master", ["video"], "high"],
    ["anthropic/claude-sonnet-4", ["text"], "high"],
    ["qwen/qwen3-vl-235b-instruct", ["text"], "high"],
    ["vendor/mystery-2027", [], "low"],
  ] as const)("classifies %s without mistaking vision input for image generation", (id, modalities, confidence) => {
    expect(classifyModelId(id)).toEqual({ modalities, confidence })
  })

  it("merges one provider response without overwriting confirmed choices or other providers", () => {
    const existing = [
      {
        id: "vendor/mystery",
        baseUrl: "https://one.example/v1",
        modalities: ["video"] as const,
        guessedModalities: [] as const,
        confidence: "low" as const,
        confirmed: true,
      },
      {
        id: "other/image",
        baseUrl: "https://two.example/v1",
        modalities: ["image"] as const,
        guessedModalities: ["image"] as const,
        confidence: "high" as const,
        confirmed: true,
      },
    ]

    const merged = mergeDiscoveredModels({
      catalog: existing,
      baseUrl: "https://one.example/v1/",
      modelIds: ["openai/gpt-image-1", "vendor/mystery", "openai/gpt-image-1"],
    })

    expect(merged).toEqual([
      existing[0],
      {
        id: "openai/gpt-image-1",
        baseUrl: "https://one.example/v1",
        modalities: ["image"],
        guessedModalities: ["image"],
        confidence: "high",
        confirmed: false,
      },
      existing[1],
    ])
  })

  it("auto-confirms server-curated suggestions while leaving remote guesses reviewable", () => {
    const catalog = mergeDiscoveredModels({
      catalog: [],
      baseUrl: "https://api.minimax.io/v1",
      modelIds: ["MiniMax-Hailuo-2.3", "vendor/mystery"],
      trustedModelIds: ["MiniMax-Hailuo-2.3"],
    })

    expect(catalog.find((entry) => entry.id === "MiniMax-Hailuo-2.3")).toMatchObject({ confirmed: true, modalities: ["video"] })
    expect(catalog.find((entry) => entry.id === "vendor/mystery")).toMatchObject({ confirmed: false })
  })

  it("marks an edited classification as confirmed and lists only matching confirmed models by default", () => {
    const discovered = mergeDiscoveredModels({
      catalog: [],
      baseUrl: "https://models.example/v1",
      modelIds: ["vendor/mystery", "openai/gpt-image-1"],
    })
    const confirmed = setCatalogEntryClassification(discovered, {
      baseUrl: "https://models.example/v1",
      id: "vendor/mystery",
      modalities: ["image", "video"],
      confirmed: true,
    })

    expect(listCatalogModels(confirmed, {
      baseUrl: "https://models.example/v1/",
      modality: "image",
    })).toEqual(["vendor/mystery"])
    expect(listCatalogModels(confirmed, {
      baseUrl: "https://models.example/v1",
      modality: "image",
      includeUnconfirmed: true,
    })).toEqual(["openai/gpt-image-1", "vendor/mystery"])
  })

  it("persists only validated catalog fields in sessionStorage", () => {
    const catalog = mergeDiscoveredModels({
      catalog: [],
      baseUrl: "https://models.example/v1",
      modelIds: ["openai/gpt-image-1"],
    })
    saveModelCatalogToSession(catalog)

    expect(readModelCatalogFromSession()).toEqual(catalog)
    expect(window.sessionStorage.getItem(MODEL_CATALOG_SESSION_KEY)).not.toContain("apiKey")
    expect(parseModelCatalog('[{"id":"","baseUrl":"javascript:alert(1)"}]')).toEqual([])
  })

  it("keeps same-base-url connections isolated and migrates matching legacy entries", () => {
    const baseUrl = "https://same-provider.example/v1"
    const catalog = [
      {
        id: "shared-model",
        connectionId: "connection-a",
        baseUrl,
        modalities: ["image"] as const,
        guessedModalities: ["image"] as const,
        confidence: "high" as const,
        confirmed: true,
      },
      {
        id: "shared-model",
        connectionId: "connection-b",
        baseUrl,
        modalities: ["text"] as const,
        guessedModalities: ["text"] as const,
        confidence: "high" as const,
        confirmed: true,
      },
      {
        id: "legacy-model",
        baseUrl,
        modalities: ["text"] as const,
        guessedModalities: ["text"] as const,
        confidence: "high" as const,
        confirmed: true,
      },
    ]

    const merged = mergeDiscoveredModels({
      catalog,
      connectionId: "connection-b",
      baseUrl: `${baseUrl}/`,
      modelIds: ["shared-model", "legacy-model", "new-model"],
    })

    expect(merged).toContainEqual(expect.objectContaining({
      id: "shared-model",
      connectionId: "connection-a",
      modalities: ["image"],
    }))
    expect(merged).toContainEqual(expect.objectContaining({
      id: "shared-model",
      connectionId: "connection-b",
      modalities: ["text"],
    }))
    expect(merged).toContainEqual(expect.objectContaining({ id: "legacy-model", connectionId: "connection-b" }))
    expect(merged).toContainEqual(expect.objectContaining({ id: "new-model", connectionId: "connection-b" }))
  })

  it("lists only confirmed text models belonging to the current connection", () => {
    const catalog = mergeDiscoveredModels({
      catalog: [],
      connectionId: "connection-a",
      baseUrl: "https://models.example/v1",
      modelIds: ["gpt-4.1", "image-model"],
    })
    const withOtherConnection = mergeDiscoveredModels({
      catalog,
      connectionId: "connection-b",
      baseUrl: "https://models.example/v1",
      modelIds: ["claude-3.7"],
    })
    const confirmed = setCatalogEntryClassification(withOtherConnection, {
      connectionId: "connection-a",
      baseUrl: "https://models.example/v1",
      id: "gpt-4.1",
      modalities: ["text"],
      confirmed: true,
    })

    expect(listCatalogModels(confirmed, {
      connectionId: "connection-a",
      baseUrl: "https://models.example/v1",
      modality: "text",
    })).toEqual(["gpt-4.1"])
    expect(listCatalogModels(confirmed, {
      connectionId: "connection-b",
      baseUrl: "https://models.example/v1",
      modality: "text",
    })).toEqual([])
  })

  it("stores sanitized inference health and filters text choices to available models", () => {
    const catalog = mergeDiscoveredModels({
      catalog: [],
      connectionId: "connection-a",
      baseUrl: "https://models.example/v1",
      modelIds: ["gpt-4.1", "gpt-4.1-mini"],
    }).map((entry) => ({ ...entry, confirmed: true }))
    const available = setCatalogEntryHealth(catalog, {
      connectionId: "connection-a",
      baseUrl: "https://models.example/v1",
      id: "gpt-4.1",
      health: { status: "available", checkedAt: "2026-08-28T08:00:00.000Z" },
    })
    const checked = setCatalogEntryHealth(available, {
      connectionId: "connection-a",
      baseUrl: "https://models.example/v1",
      id: "gpt-4.1-mini",
      health: {
        status: "unavailable",
        checkedAt: "2026-08-28T08:01:00.000Z",
        errorCode: "HTTP_404",
        message: "模型推理失败（HTTP 404）",
      },
    })

    expect(listCatalogModels(checked, {
      connectionId: "connection-a",
      baseUrl: "https://models.example/v1",
      modality: "text",
      onlyAvailable: true,
    })).toEqual(["gpt-4.1"])
    expect(parseModelCatalog(JSON.stringify(checked))).toEqual(checked)
  })

  it("clears stale health for one connection without changing classifications", () => {
    const baseUrl = "https://models.example/v1"
    const entry = {
      id: "gpt-4.1",
      connectionId: "connection-a",
      baseUrl,
      modalities: ["text"] as const,
      guessedModalities: ["text"] as const,
      confidence: "high" as const,
      confirmed: true,
      health: { status: "available" as const, checkedAt: "2026-08-28T08:00:00.000Z" },
    }
    const other = { ...entry, connectionId: "connection-b" }

    expect(clearConnectionModelHealth([entry, other], {
      connectionId: "connection-a",
      baseUrl,
    })).toEqual([
      expect.not.objectContaining({ health: expect.anything() }),
      other,
    ])
  })

  it("drops malformed health data loaded from session storage", () => {
    const parsed = parseModelCatalog(JSON.stringify([{
      id: "gpt-4.1",
      baseUrl: "https://models.example/v1",
      modalities: ["text"],
      guessedModalities: ["text"],
      confidence: "high",
      confirmed: true,
      health: { status: "available", checkedAt: "not-a-date", message: "should not survive" },
    }]))

    expect(parsed).toEqual([expect.not.objectContaining({ health: expect.anything() })])
  })
})
