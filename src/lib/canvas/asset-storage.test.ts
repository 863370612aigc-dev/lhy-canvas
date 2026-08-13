import {
  access,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { persistCanvasAsset } from "./asset-storage"

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
  "base64"
)
const OTHER_PNG = Buffer.concat([PNG, Buffer.from([0])])
const TINY_MP4 = Buffer.from([
  0x00, 0x00, 0x00, 0x18,
  0x66, 0x74, 0x79, 0x70,
  0x6d, 0x34, 0x76, 0x20,
  0x00, 0x00, 0x00, 0x00,
  0x69, 0x73, 0x6f, 0x6d,
  0x6d, 0x70, 0x34, 0x32,
])

const temporaryRoots: string[] = []

async function temporaryRoot(prefix: string) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  temporaryRoots.push(root)
  return root
}

afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(
    temporaryRoots.splice(0).map((root) =>
      rm(root, { recursive: true, force: true })
    )
  )
})

describe("persistCanvasAsset", () => {
  it("writes content-addressed image data outside public without exposing a path", async () => {
    const dataRoot = await temporaryRoot("lhy-private-assets-")
    const repositoryRoot = process.cwd()

    const stored = await persistCanvasAsset(
      { bytes: PNG, kind: "image", mimeType: "image/png" },
      { dataRoot, repositoryRoot }
    )

    expect(stored.fileName).toMatch(/^[a-f0-9]{64}\.png$/)
    expect(stored.url).toBe(`/canvas-assets/${stored.fileName}`)
    expect(stored).toMatchObject({
      kind: "image",
      mimeType: "image/png",
      size: PNG.length,
    })
    expect(JSON.stringify(stored)).not.toContain(dataRoot)
    await expect(
      readFile(join(dataRoot, "data", "canvas-assets", stored.fileName))
    ).resolves.toEqual(PNG)
    await expect(
      access(join(repositoryRoot, "public", "canvas-assets", stored.fileName))
    ).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("deduplicates identical bytes and names different bytes deterministically", async () => {
    const dataRoot = await temporaryRoot("lhy-deduplicated-assets-")
    const options = { dataRoot, repositoryRoot: process.cwd() }

    const first = await persistCanvasAsset(
      { bytes: PNG, kind: "image", mimeType: "image/png" },
      options
    )
    const duplicate = await persistCanvasAsset(
      { bytes: PNG, kind: "image", mimeType: "image/png" },
      options
    )
    const changed = await persistCanvasAsset(
      { bytes: OTHER_PNG, kind: "image", mimeType: "image/png" },
      options
    )
    const changedAgain = await persistCanvasAsset(
      { bytes: OTHER_PNG, kind: "image", mimeType: "image/png" },
      options
    )

    expect(duplicate).toEqual(first)
    expect(changed.fileName).not.toBe(first.fileName)
    expect(changedAgain).toEqual(changed)
    expect(
      await readdir(join(dataRoot, "data", "canvas-assets"))
    ).toEqual(expect.arrayContaining([first.fileName, changed.fileName]))
    expect(await readdir(join(dataRoot, "data", "canvas-assets"))).toHaveLength(2)
  })

  it("leaves one complete file after concurrent writes of the same bytes", async () => {
    const dataRoot = await temporaryRoot("lhy-concurrent-assets-")
    const options = { dataRoot, repositoryRoot: process.cwd() }

    const results = await Promise.all(
      Array.from({ length: 16 }, () =>
        persistCanvasAsset(
          { bytes: TINY_MP4, kind: "video", mimeType: "video/mp4" },
          options
        )
      )
    )

    expect(new Set(results.map(({ fileName }) => fileName)).size).toBe(1)
    const files = await readdir(join(dataRoot, "data", "canvas-assets"))
    expect(files).toEqual([results[0].fileName])
    await expect(
      readFile(join(dataRoot, "data", "canvas-assets", results[0].fileName))
    ).resolves.toEqual(TINY_MP4)
  })

  it("refuses a corrupt pre-existing content-addressed target", async () => {
    const dataRoot = await temporaryRoot("lhy-corrupt-target-")
    const options = { dataRoot, repositoryRoot: process.cwd() }
    const expected = await persistCanvasAsset(
      { bytes: PNG, kind: "image", mimeType: "image/png" },
      options
    )
    const targetPath = join(dataRoot, "data", "canvas-assets", expected.fileName)
    await writeFile(targetPath, Buffer.alloc(PNG.length, 0))

    await expect(
      persistCanvasAsset(
        { bytes: PNG, kind: "image", mimeType: "image/png" },
        options
      )
    ).rejects.toMatchObject({ code: "media-signature-mismatch" })
  })

  it("rejects every SVG write, including script-bearing SVG, and MIME spoofing", async () => {
    const dataRoot = await temporaryRoot("lhy-mime-assets-")
    const options = { dataRoot, repositoryRoot: process.cwd() }
    const safeSvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" /></svg>'
    )
    const scriptedSvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    )

    await expect(
      persistCanvasAsset(
        { bytes: safeSvg, kind: "image", mimeType: "image/svg+xml" },
        options
      )
    ).rejects.toMatchObject({ code: "svg-write-forbidden" })
    await expect(
      persistCanvasAsset(
        { bytes: scriptedSvg, kind: "image", mimeType: "image/svg+xml" },
        options
      )
    ).rejects.toMatchObject({ code: "svg-write-forbidden" })
    await expect(
      persistCanvasAsset(
        { bytes: Buffer.from("<html>not an image</html>"), kind: "image", mimeType: "image/png" },
        options
      )
    ).rejects.toMatchObject({ code: "media-signature-mismatch" })
    await expect(
      persistCanvasAsset(
        { bytes: PNG, kind: "image", mimeType: "text/html" },
        options
      )
    ).rejects.toMatchObject({ code: "unsupported-media-type" })
    await expect(
      persistCanvasAsset(
        { bytes: PNG, kind: "video", mimeType: "video/mp4" },
        options
      )
    ).rejects.toMatchObject({ code: "media-signature-mismatch" })
  })

  it("rejects empty and oversized media without leaving a temp artifact", async () => {
    const dataRoot = await temporaryRoot("lhy-sized-assets-")
    const options = {
      dataRoot,
      maxBytes: 4,
      repositoryRoot: process.cwd(),
    }

    await expect(
      persistCanvasAsset(
        { bytes: Buffer.alloc(0), kind: "image", mimeType: "image/png" },
        options
      )
    ).rejects.toMatchObject({ code: "empty-media" })
    await expect(
      persistCanvasAsset(
        { bytes: PNG, kind: "image", mimeType: "image/png" },
        options
      )
    ).rejects.toMatchObject({ code: "media-too-large" })
    await expect(
      readdir(join(dataRoot, "data", "canvas-assets"))
    ).rejects.toMatchObject({ code: "ENOENT" })
  })

})
