import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { POST } from "./route"
import { persistCanvasAsset } from "../../../lib/canvas/asset-storage"
import {
  cleanupAssetResolutionFixtures,
  createAssetResolutionFixture,
  createBrokenAssetDataRoot,
} from "../../../lib/canvas/asset-storage.test-support"

const createRequest = (body: unknown) =>
  new Request("http://localhost/api/cutout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })

describe("cutout route", () => {
  const originalServiceUrl = process.env.BIREFNET_SERVICE_URL
  const originalDataRoot = process.env.LHY_CANVAS_DATA_DIR
  let dataRoot: string | undefined

  afterEach(async () => {
    process.env.BIREFNET_SERVICE_URL = originalServiceUrl
    if (originalDataRoot === undefined) delete process.env.LHY_CANVAS_DATA_DIR
    else process.env.LHY_CANVAS_DATA_DIR = originalDataRoot
    vi.restoreAllMocks()
    await cleanupAssetResolutionFixtures()
    if (dataRoot) await rm(dataRoot, { recursive: true, force: true })
    dataRoot = undefined
  })

  it("returns a clear error when the local BiRefNet service is unavailable", async () => {
    delete process.env.BIREFNET_SERVICE_URL
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("connect ECONNREFUSED"))

    const response = await POST(createRequest({ imageSrc: "data:image/png;base64,abc", width: 100, height: 100 }))
    const payload = (await response.json()) as { error: string }

    expect(response.status).toBe(502)
    expect(payload.error).toContain("BiRefNet HR 服务未启动")
  })

  it("returns a transparent cutout image version from the BiRefNet service", async () => {
    process.env.BIREFNET_SERVICE_URL = "http://localhost:7861/"
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ image: "iVBOR".repeat(24) }), { status: 200 })
    )

    const response = await POST(createRequest({ imageSrc: "data:image/png;base64,abc", width: 120, height: 80 }))
    const payload = (await response.json()) as { version: { src: string; width: number; height: number } }

    expect(response.status).toBe(200)
    expect(payload.version.src).toMatch(/^data:image\/png;base64,/)
    expect(payload.version.width).toBe(120)
    expect(payload.version.height).toBe(80)
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "http://localhost:7861/cutout",
      expect.objectContaining({
        method: "POST",
      })
    )
  })

  it("converts a persisted canvas asset into a data URL for BiRefNet", async () => {
    process.env.BIREFNET_SERVICE_URL = "http://localhost:7861"
    dataRoot = await mkdtemp(join(tmpdir(), "lhy-cutout-private-"))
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
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ image: "iVBOR".repeat(24) }), {
        status: 200,
      })
    )

    const response = await POST(
      createRequest({
        imageSrc: stored.url,
        width: 1,
        height: 1,
      })
    )

    expect(response.status).toBe(200)
    const request = fetchSpy.mock.calls[0]?.[1]
    const body = JSON.parse(String(request?.body)) as { image: string }
    expect(body.image).toMatch(/^data:image\/png;base64,/)
    expect(body.image).not.toContain("/canvas-assets/")
  })

  it("passes real private-first and legacy fallback bytes to BiRefNet", async () => {
    process.env.BIREFNET_SERVICE_URL = "http://localhost:7861"
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
      "base64"
    )
    const fixture = await createAssetResolutionFixture({
      privateBytes: Buffer.concat([png, Buffer.from("cutout-private")]),
      legacyCollisionBytes: Buffer.concat([png, Buffer.from("cutout-collision")]),
      legacyOnlyBytes: Buffer.concat([png, Buffer.from("cutout-legacy")]),
      testName: "cutout-reader",
    })
    const received: Buffer[] = []
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { image: string }
      received.push(Buffer.from(body.image.split(",")[1], "base64"))
      return Response.json({ image: "iVBOR".repeat(24) })
    })

    const privateResponse = await POST(
      createRequest({ imageSrc: fixture.privateUrl, width: 1, height: 1 })
    )
    const legacyResponse = await POST(
      createRequest({ imageSrc: fixture.legacyOnlyUrl, width: 1, height: 1 })
    )

    expect(privateResponse.status).toBe(200)
    expect(legacyResponse.status).toBe(200)
    expect(received).toEqual([fixture.privateBytes, fixture.legacyOnlyBytes])
  })

  it("redacts a broken private storage junction", async () => {
    const dataRoot = await createBrokenAssetDataRoot("cutout-broken")
    const response = await POST(
      createRequest({ imageSrc: "/canvas-assets/missing.png" })
    )
    const text = await response.text()

    expect(response.status).toBe(400)
    expect(text).not.toContain(dataRoot)
  })

  it("forwards the concrete BiRefNet validation detail", async () => {
    process.env.BIREFNET_SERVICE_URL = "http://localhost:7861"
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ detail: "Unsupported image input: missing file" }),
        { status: 400 }
      )
    )

    const response = await POST(
      createRequest({ imageSrc: "data:image/png;base64,abc" })
    )
    const payload = (await response.json()) as { error: string }

    expect(response.status).toBe(400)
    expect(payload.error).toContain("Unsupported image input: missing file")
  })
})
