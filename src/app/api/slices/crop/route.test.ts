import sharp from "sharp"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { persistCanvasAsset } from "../../../../lib/canvas/asset-storage"
import {
  cleanupAssetResolutionFixtures,
  createAssetResolutionFixture,
  createBrokenAssetDataRoot,
} from "../../../../lib/canvas/asset-storage.test-support"
import { POST } from "./route"

const roots: string[] = []

afterEach(async () => {
  delete process.env.LHY_CANVAS_DATA_DIR
  await cleanupAssetResolutionFixtures()
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))
  )
})

const candidate = {
  id: "manual-1",
  name: "manual-1",
  assetType: "region" as const,
  cropMode: "rectangle" as const,
  x: 10,
  y: 20,
  width: 30,
  height: 25,
  confidence: 1,
  recommended: true,
}

describe("POST /api/slices/crop", () => {
  it("crops exact source pixel regions", async () => {
    const source = await sharp({
      create: { width: 100, height: 80, channels: 4, background: "#ff0000" },
    }).png().toBuffer()
    const response = await POST(new Request("http://localhost/api/slices/crop", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sourceImageSrc: `data:image/png;base64,${source.toString("base64")}`,
        candidates: [candidate],
      }),
    }))
    const payload = await response.json()
    const result = Buffer.from(payload.slices[0].src.split(",")[1], "base64")
    const metadata = await sharp(result).metadata()

    expect(response.status).toBe(200)
    expect(metadata).toMatchObject({ width: 30, height: 25 })
  })

  it("crops a private canvas asset through the shared resolver", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-crop-private-"))
    roots.push(dataRoot)
    process.env.LHY_CANVAS_DATA_DIR = dataRoot
    const source = await sharp({
      create: { width: 100, height: 80, channels: 4, background: "#00ff00" },
    }).png().toBuffer()
    const stored = await persistCanvasAsset(
      { bytes: source, kind: "image", mimeType: "image/png" },
      { dataRoot, repositoryRoot: process.cwd() }
    )

    const response = await POST(new Request("http://localhost/api/slices/crop", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceImageSrc: stored.url, candidates: [candidate] }),
    }))

    expect(response.status).toBe(200)
  })

  it("crops real private-first and legacy fallback pixels", async () => {
    const privateBytes = await sharp({
      create: { width: 100, height: 80, channels: 4, background: "#00ff00" },
    }).png().toBuffer()
    const collisionBytes = await sharp({
      create: { width: 100, height: 80, channels: 4, background: "#ff0000" },
    }).png().toBuffer()
    const legacyOnlyBytes = await sharp({
      create: { width: 100, height: 80, channels: 4, background: "#0000ff" },
    }).png().toBuffer()
    const fixture = await createAssetResolutionFixture({
      privateBytes,
      legacyCollisionBytes: collisionBytes,
      legacyOnlyBytes,
      testName: "crop-reader",
    })
    const requestFor = (sourceImageSrc: string) =>
      new Request("http://localhost/api/slices/crop", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sourceImageSrc, candidates: [candidate] }),
      })

    const privatePayload = await (await POST(requestFor(fixture.privateUrl))).json()
    const legacyPayload = await (await POST(requestFor(fixture.legacyOnlyUrl))).json()
    const privatePixel = await sharp(
      Buffer.from(privatePayload.slices[0].src.split(",")[1], "base64")
    ).removeAlpha().raw().toBuffer()
    const legacyPixel = await sharp(
      Buffer.from(legacyPayload.slices[0].src.split(",")[1], "base64")
    ).removeAlpha().raw().toBuffer()

    expect([...privatePixel.subarray(0, 3)]).toEqual([0, 255, 0])
    expect([...legacyPixel.subarray(0, 3)]).toEqual([0, 0, 255])
  })

  it("redacts a broken private storage junction", async () => {
    const dataRoot = await createBrokenAssetDataRoot("crop-broken")
    const response = await POST(new Request("http://localhost/api/slices/crop", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sourceImageSrc: "/canvas-assets/missing.png",
        candidates: [candidate],
      }),
    }))
    const text = await response.text()

    expect(response.status).toBe(400)
    expect(text).not.toContain(dataRoot)
  })
})
