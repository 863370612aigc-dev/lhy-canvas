import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { persistCanvasAsset } from "../../canvas/asset-storage"
import {
  cleanupAssetResolutionFixtures,
  createAssetResolutionFixture,
  createBrokenAssetDataRoot,
} from "../../canvas/asset-storage.test-support"
import { sourceToModelImageUrl } from "./ark-seedance"

const roots: string[] = []

afterEach(async () => {
  delete process.env.LHY_CANVAS_DATA_DIR
  await cleanupAssetResolutionFixtures()
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))
  )
})

describe("Ark Seedance canvas asset input", () => {
  it("resolves a private canvas image through the shared resolver", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-ark-private-"))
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

    await expect(sourceToModelImageUrl(stored.url)).resolves.toMatch(
      /^data:image\/png;base64,/
    )
  })

  it("uses real private-first and legacy fallback canvas image bytes", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
      "base64"
    )
    const fixture = await createAssetResolutionFixture({
      privateBytes: Buffer.concat([png, Buffer.from("ark-private")]),
      legacyCollisionBytes: Buffer.concat([png, Buffer.from("ark-collision")]),
      legacyOnlyBytes: Buffer.concat([png, Buffer.from("ark-legacy")]),
      testName: "ark-reader",
    })

    const privateUrl = await sourceToModelImageUrl(fixture.privateUrl)
    const legacyUrl = await sourceToModelImageUrl(fixture.legacyOnlyUrl)

    expect(Buffer.from(privateUrl.split(",")[1], "base64")).toEqual(
      fixture.privateBytes
    )
    expect(Buffer.from(legacyUrl.split(",")[1], "base64")).toEqual(
      fixture.legacyOnlyBytes
    )
  })

  it("redacts a broken private storage junction", async () => {
    const dataRoot = await createBrokenAssetDataRoot("ark-broken")
    await expect(
      sourceToModelImageUrl("/canvas-assets/missing.png")
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toMatchObject({ code: "asset-read-failed" })
      expect(String(error)).not.toContain(dataRoot)
      return true
    })
  })
})
