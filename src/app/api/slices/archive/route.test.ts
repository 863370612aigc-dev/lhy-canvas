import { unzipSync } from "fflate"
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

describe("POST /api/slices/archive", () => {
  it("packages the original, slices and manifest", async () => {
    const pixel = "data:image/png;base64,iVBORw0KGgo="
    const response = await POST(new Request("http://localhost/api/slices/archive", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        archiveName: "screen-assets",
        original: { name: "screen.png", src: pixel },
        slices: [{ name: "logo.png", src: pixel }],
        manifest: { version: "2.1.2" },
      }),
    }))
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()))

    expect(response.status).toBe(200)
    expect(Object.keys(files).sort()).toEqual([
      "manifest.json",
      "original/screen.png",
      "slices/logo.png",
    ])
  })

  it("packages a private canvas asset through the shared resolver", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-archive-private-"))
    roots.push(dataRoot)
    process.env.LHY_CANVAS_DATA_DIR = dataRoot
    const bytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
      "base64"
    )
    const stored = await persistCanvasAsset(
      { bytes, kind: "image", mimeType: "image/png" },
      { dataRoot, repositoryRoot: process.cwd() }
    )

    const response = await POST(new Request("http://localhost/api/slices/archive", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        archiveName: "private-assets",
        original: { name: "source.png", src: stored.url },
        slices: [{ name: "copy.png", src: stored.url }],
        manifest: { source: "private" },
      }),
    }))
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()))

    expect(response.status).toBe(200)
    expect(Buffer.from(files["original/source.png"])).toEqual(bytes)
    expect(Buffer.from(files["slices/copy.png"])).toEqual(bytes)
  })

  it("packages real private-first and legacy fallback bytes", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
      "base64"
    )
    const fixture = await createAssetResolutionFixture({
      privateBytes: Buffer.concat([png, Buffer.from("archive-private")]),
      legacyCollisionBytes: Buffer.concat([png, Buffer.from("archive-collision")]),
      legacyOnlyBytes: Buffer.concat([png, Buffer.from("archive-legacy")]),
      testName: "archive-reader",
    })
    const response = await POST(new Request("http://localhost/api/slices/archive", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        archiveName: "resolver-assets",
        original: { name: "private.png", src: fixture.privateUrl },
        slices: [{ name: "legacy.png", src: fixture.legacyOnlyUrl }],
        manifest: {},
      }),
    }))
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()))

    expect(response.status).toBe(200)
    expect(Buffer.from(files["original/private.png"])).toEqual(fixture.privateBytes)
    expect(Buffer.from(files["slices/legacy.png"])).toEqual(fixture.legacyOnlyBytes)
  })

  it("redacts a broken private storage junction", async () => {
    const dataRoot = await createBrokenAssetDataRoot("archive-broken")
    const response = await POST(new Request("http://localhost/api/slices/archive", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        archiveName: "broken",
        original: { name: "missing.png", src: "/canvas-assets/missing.png" },
        slices: [{ name: "copy.png", src: "/canvas-assets/missing.png" }],
        manifest: {},
      }),
    }))
    const text = await response.text()

    expect(response.status).toBe(400)
    expect(text).not.toContain(dataRoot)
  })
})
