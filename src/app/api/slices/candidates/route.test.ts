import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { persistCanvasAsset } from "../../../../lib/canvas/asset-storage"
import {
  cleanupAssetResolutionFixtures,
  createAssetResolutionFixture,
  createBrokenAssetDataRoot,
} from "../../../../lib/canvas/asset-storage.test-support"
import { POST } from "./route"

const roots: string[] = []

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  delete process.env.LHY_CANVAS_DATA_DIR
  await cleanupAssetResolutionFixtures()
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))
  )
})

describe("POST /api/slices/candidates", () => {
  it("normalizes visual model candidates", async () => {
    vi.stubEnv("OMNIPARSER_URL", "")
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        isUiDesign: true,
        confidence: 0.94,
        assets: [{ name: "logo", assetType: "logo", x: 12, y: 10, width: 80, height: 40, confidence: 0.9 }],
      }) } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)

    const response = await POST(new Request("http://localhost/api/slices/candidates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sourceImageSrc: "data:image/png;base64,AA==",
        width: 360,
        height: 640,
        textBaseUrl: "https://example.com/v1",
        textApiKey: "secret",
        textModel: "vision-model",
      }),
    }))
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(payload.detector).toBe("vision-model")
    expect(payload.candidates[0]).toMatchObject({ name: "logo", assetType: "logo", width: 80 })
  })

  it("uses OpenRouter's chat endpoint and requests structured JSON", async () => {
    vi.stubEnv("OMNIPARSER_URL", "")
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe("https://openrouter.ai/api/v1/chat/completions")
      const requestBody = JSON.parse(String(init?.body)) as {
        temperature?: number
        response_format?: { type?: string }
        reasoning?: { effort?: string; exclude?: boolean }
        messages?: Array<{ content?: Array<{ type?: string; image_url?: { detail?: string } }> }>
      }
      expect(requestBody.response_format).toEqual({ type: "json_object" })
      expect(requestBody.reasoning).toEqual({ effort: "low", exclude: true })
      expect(requestBody.temperature).toBeUndefined()
      expect(requestBody.messages?.[0]?.content?.[1]?.image_url?.detail).toBe("high")

      return new Response(JSON.stringify({
        choices: [{
          message: {
            content: [{
              type: "output_text",
              text: "```json\n{\"isUiDesign\":true,\"confidence\":0.9,\"assets\":[{\"name\":\"hero\",\"assetType\":\"illustration\",\"x\":20,\"y\":30,\"width\":180,\"height\":120,\"confidence\":0.9}]}\n```",
            }],
          },
        }],
      }), { status: 200, headers: { "Content-Type": "application/json" } })
    })
    vi.stubGlobal("fetch", fetchMock)

    const response = await POST(new Request("http://localhost/api/slices/candidates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sourceImageSrc: "data:image/png;base64,AA==",
        width: 360,
        height: 640,
        textBaseUrl: "https://openrouter.ai/",
        textApiKey: "secret",
        textModel: "gpt-5.5",
      }),
    }))
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.candidates[0]).toMatchObject({ name: "hero", width: 180 })
  })

  it("resolves a private canvas image before calling the visual model", async () => {
    vi.stubEnv("OMNIPARSER_URL", "")
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-candidates-private-"))
    roots.push(dataRoot)
    process.env.LHY_CANVAS_DATA_DIR = dataRoot
    const stored = await persistCanvasAsset(
      {
        bytes: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
          "base64"
        ),
        kind: "image",
        mimeType: "image/png",
      },
      { dataRoot, repositoryRoot: process.cwd() }
    )
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ content: Array<{ image_url?: { url: string } }> }>
      }
      expect(body.messages[0].content[1].image_url?.url).toMatch(
        /^data:image\/png;base64,/
      )
      return Response.json({
        choices: [{ message: { content: JSON.stringify({
          isUiDesign: true,
          confidence: 0.9,
          assets: [{ name: "image", assetType: "illustration", x: 0, y: 0, width: 8, height: 8, confidence: 1 }],
        }) } }],
      })
    })
    vi.stubGlobal("fetch", fetchMock)

    const response = await POST(new Request("http://localhost/api/slices/candidates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sourceImageSrc: stored.url,
        width: 8,
        height: 8,
        textBaseUrl: "https://example.com/v1",
        textApiKey: "secret",
        textModel: "vision-model",
      }),
    }))

    expect(response.status).toBe(200)
  })

  it("sends real private-first and legacy fallback bytes to the visual model", async () => {
    vi.stubEnv("OMNIPARSER_URL", "")
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
      "base64"
    )
    const fixture = await createAssetResolutionFixture({
      privateBytes: Buffer.concat([png, Buffer.from("candidates-private")]),
      legacyCollisionBytes: Buffer.concat([png, Buffer.from("candidates-collision")]),
      legacyOnlyBytes: Buffer.concat([png, Buffer.from("candidates-legacy")]),
      testName: "candidates-reader",
    })
    const received: Buffer[] = []
    vi.stubGlobal("fetch", vi.fn(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ content: Array<{ image_url?: { url: string } }> }>
      }
      const url = body.messages[0].content[1].image_url?.url ?? ""
      received.push(Buffer.from(url.split(",")[1], "base64"))
      return Response.json({
        choices: [{ message: { content: JSON.stringify({
          isUiDesign: true,
          confidence: 1,
          assets: [{ name: "asset", assetType: "region", x: 0, y: 0, width: 8, height: 8, confidence: 1 }],
        }) } }],
      })
    }))
    const requestFor = (sourceImageSrc: string) =>
      new Request("http://localhost/api/slices/candidates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sourceImageSrc,
          width: 8,
          height: 8,
          textBaseUrl: "https://example.test/v1",
          textApiKey: "secret",
          textModel: "vision-model",
        }),
      })

    const privateResponse = await POST(requestFor(fixture.privateUrl))
    const legacyResponse = await POST(requestFor(fixture.legacyOnlyUrl))

    expect(privateResponse.status).toBe(200)
    expect(legacyResponse.status).toBe(200)
    expect(received).toEqual([fixture.privateBytes, fixture.legacyOnlyBytes])
  })

  it("redacts a broken private storage junction", async () => {
    vi.stubEnv("OMNIPARSER_URL", "")
    const dataRoot = await createBrokenAssetDataRoot("candidates-broken")
    const response = await POST(new Request("http://localhost/api/slices/candidates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sourceImageSrc: "/canvas-assets/missing.png",
        width: 8,
        height: 8,
        textBaseUrl: "https://example.test/v1",
        textApiKey: "secret",
        textModel: "vision-model",
      }),
    }))
    const text = await response.text()

    expect(response.status).toBe(400)
    expect(text).not.toContain(dataRoot)
  })
})
