import { access, mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import type { ImageVersion } from "@/lib/canvas/types"
import {
  cleanupAssetResolutionFixtures,
  createBrokenAssetDataRoot,
} from "../../../lib/canvas/asset-storage.test-support"

import { POST } from "./route"

const PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII="
const createdRoots: string[] = []
const originalDataRoot = process.env.LHY_CANVAS_DATA_DIR

afterEach(async () => {
  if (originalDataRoot === undefined) delete process.env.LHY_CANVAS_DATA_DIR
  else process.env.LHY_CANVAS_DATA_DIR = originalDataRoot
  await Promise.all(
    createdRoots.splice(0).map((root) =>
      rm(root, { recursive: true, force: true })
    )
  )
  await cleanupAssetResolutionFixtures()
})

async function usePrivateDataRoot() {
  const root = await mkdtemp(join(tmpdir(), "lhy-canvas-assets-route-"))
  createdRoots.push(root)
  process.env.LHY_CANVAS_DATA_DIR = root
  return root
}

function version(versionId: string, src = PNG_DATA_URL): ImageVersion {
  return {
    versionId,
    prompt: "test image",
    src,
    width: 1,
    height: 1,
    createdAt: "2026-08-12T00:00:00.000Z",
  }
}

async function postVersion(imageVersion: ImageVersion) {
  return POST(
    new Request("http://localhost/api/canvas-assets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: imageVersion }),
    })
  )
}

describe("POST /api/canvas-assets", () => {
  it("persists data URL images in the private content-addressed store", async () => {
    const dataRoot = await usePrivateDataRoot()

    const response = await postVersion(version("version-test"))
    const payload = (await response.json()) as {
      version: ImageVersion
      asset: { fileName: string; mimeType: string; size: number }
    }

    expect(response.status).toBe(200)
    expect(payload.version.src).toMatch(/^\/canvas-assets\/[a-f0-9]{64}\.png$/)
    expect(payload.asset).not.toHaveProperty("path")
    expect(JSON.stringify(payload)).not.toContain(dataRoot)
    await expect(
      access(join(dataRoot, "data", "canvas-assets", payload.asset.fileName))
    ).resolves.toBeUndefined()
    await expect(
      access(join(process.cwd(), "public", payload.version.src))
    ).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("deduplicates identical bytes across logical version names", async () => {
    const dataRoot = await usePrivateDataRoot()

    const firstResponse = await postVersion(version("version-one"))
    const secondResponse = await postVersion(version("version-two"))
    const firstPayload = (await firstResponse.json()) as { version: ImageVersion }
    const secondPayload = (await secondResponse.json()) as { version: ImageVersion }

    expect(firstResponse.status).toBe(200)
    expect(secondResponse.status).toBe(200)
    expect(secondPayload.version.src).toBe(firstPayload.version.src)
    expect(await readdir(join(dataRoot, "data", "canvas-assets"))).toHaveLength(1)
  })

  it("rejects active SVG uploads without creating an asset", async () => {
    const dataRoot = await usePrivateDataRoot()
    const source =
      "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E%3C%2Fsvg%3E"

    const response = await postVersion(version("script-svg", source))

    expect(response.status).toBe(415)
    await expect(
      readdir(join(dataRoot, "data", "canvas-assets"))
    ).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("rejects missing image version data", async () => {
    const response = await POST(
      new Request("http://localhost/api/canvas-assets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      })
    )

    expect(response.status).toBe(400)
  })

  it("rejects an oversized request before parsing or writing it", async () => {
    const dataRoot = await usePrivateDataRoot()
    const response = await POST(
      new Request("http://localhost/api/canvas-assets", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(49 * 1024 * 1024),
        },
        body: JSON.stringify({ version: version("too-large") }),
      })
    )

    expect(response.status).toBe(413)
    await expect(
      readdir(join(dataRoot, "data", "canvas-assets"))
    ).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("redacts a broken private storage junction from the response", async () => {
    const dataRoot = await createBrokenAssetDataRoot("asset-post-broken")
    const response = await postVersion(version("broken-root"))
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(text).not.toContain(dataRoot)
    expect(text).not.toMatch(/[A-Z]:[\\/](?:Users|Windows|Program Files)/i)
  })
})
