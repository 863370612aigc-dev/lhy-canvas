import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  downloadAndPersistCanvasAsset,
  persistCanvasAsset,
  readCanvasAsset,
  validateCanvasAssetFileName,
} from "./asset-storage"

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

describe("readCanvasAsset", () => {
  it("prefers private bytes and falls back to untouched legacy assets", async () => {
    const dataRoot = await temporaryRoot("lhy-private-first-")
    const legacyRoot = await temporaryRoot("lhy-legacy-assets-")
    const options = { dataRoot, legacyRoot, repositoryRoot: process.cwd() }
    const stored = await persistCanvasAsset(
      { bytes: PNG, kind: "image", mimeType: "image/png" },
      options
    )
    await writeFile(join(legacyRoot, stored.fileName), OTHER_PNG)
    const legacyName = "legacy-only-video.mp4"
    await writeFile(join(legacyRoot, legacyName), TINY_MP4)

    const privateAsset = await readCanvasAsset(stored.fileName, options)
    const legacyAsset = await readCanvasAsset(legacyName, options)

    expect(privateAsset.source).toBe("private")
    expect(privateAsset.bytes).toEqual(PNG)
    expect(legacyAsset.source).toBe("legacy")
    expect(legacyAsset.bytes).toEqual(TINY_MP4)
    expect(legacyAsset.mimeType).toBe("video/mp4")
    await expect(readFile(join(legacyRoot, legacyName))).resolves.toEqual(TINY_MP4)
  })

  it("does not create the private store while reading a legacy-only asset", async () => {
    const parent = await temporaryRoot("lhy-legacy-only-read-")
    const dataRoot = join(parent, "not-created-data-root")
    const legacyRoot = join(parent, "legacy")
    await mkdir(legacyRoot)
    await writeFile(join(legacyRoot, "legacy.png"), PNG)

    const asset = await readCanvasAsset("legacy.png", {
      dataRoot,
      legacyRoot,
      repositoryRoot: process.cwd(),
    })

    expect(asset.source).toBe("legacy")
    await expect(access(dataRoot)).rejects.toMatchObject({ code: "ENOENT" })
  })

  it.each([
    ["legacy-model.glb", "model/gltf-binary"],
    ["legacy-model.gltf", "model/gltf+json"],
  ])("reads legacy 3D asset %s as %s", async (fileName, mimeType) => {
    const parent = await temporaryRoot("lhy-legacy-3d-")
    const legacyRoot = join(parent, "legacy")
    await mkdir(legacyRoot)
    await writeFile(join(legacyRoot, fileName), Buffer.from("legacy-3d"))

    const asset = await readCanvasAsset(fileName, {
      dataRoot: join(parent, "private"),
      legacyRoot,
      repositoryRoot: process.cwd(),
    })

    expect(asset.source).toBe("legacy")
    expect(asset.mimeType).toBe(mimeType)
  })

  it.each([
    "",
    ".",
    "..",
    "../escape.png",
    "nested/escape.png",
    "nested\\escape.png",
    "C:escape.png",
    "CON.png",
    "trailing-dot.",
    "trailing-space ",
  ])("rejects an invalid asset name: %s", async (fileName) => {
    expect(() => validateCanvasAssetFileName(fileName)).toThrowError()
  })
})

describe("downloadAndPersistCanvasAsset", () => {
  it("stores bounded video responses with a validated MIME type", async () => {
    const dataRoot = await temporaryRoot("lhy-downloaded-video-")
    const fetchImpl = vi.fn(async () =>
      new Response(TINY_MP4, {
        status: 200,
        headers: { "content-type": "video/mp4" },
      })
    )

    const stored = await downloadAndPersistCanvasAsset(
      "https://provider.test/video",
      "video",
      { dataRoot, fetchImpl, repositoryRoot: process.cwd() }
    )

    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(stored.fileName).toMatch(/^[a-f0-9]{64}\.mp4$/)
  })

  it("rejects declared oversize, wrong MIME, and timed-out downloads", async () => {
    const dataRoot = await temporaryRoot("lhy-download-errors-")
    const common = { dataRoot, repositoryRoot: process.cwd() }

    await expect(
      downloadAndPersistCanvasAsset("https://provider.test/large", "video", {
        ...common,
        fetchImpl: vi.fn(async () =>
          new Response(TINY_MP4, {
            headers: {
              "content-length": "999",
              "content-type": "video/mp4",
            },
          })
        ),
        maxBytes: 20,
      })
    ).rejects.toMatchObject({ code: "media-too-large" })

    await expect(
      downloadAndPersistCanvasAsset("https://provider.test/not-video", "video", {
        ...common,
        fetchImpl: vi.fn(async () =>
          new Response(PNG, { headers: { "content-type": "image/png" } })
        ),
      })
    ).rejects.toMatchObject({ code: "unexpected-media-type" })

    const timeoutFetch = vi.fn(
      async (_input: string | URL | Request, init?: RequestInit): Promise<Response> =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true }
          )
        })
    )
    await expect(
      downloadAndPersistCanvasAsset("https://provider.test/slow", "video", {
        ...common,
        fetchImpl: timeoutFetch,
        timeoutMs: 5,
      })
    ).rejects.toMatchObject({ code: "download-timeout" })

    await expect(
      downloadAndPersistCanvasAsset("https://provider.test/slow-body", "video", {
        ...common,
        fetchImpl: vi.fn(async (_input, init) => {
          const slowBody = new ReadableStream<Uint8Array>({
            start(controller) {
              init?.signal?.addEventListener(
                "abort",
                () => controller.error(new DOMException("aborted", "AbortError")),
                { once: true }
              )
            },
          })
          return new Response(slowBody, {
            headers: { "content-type": "video/mp4" },
          })
        }),
        timeoutMs: 5,
      })
    ).rejects.toMatchObject({ code: "download-timeout" })
  })
})
