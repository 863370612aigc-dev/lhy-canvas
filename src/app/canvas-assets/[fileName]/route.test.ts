import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { GET, HEAD } from "./route"
import { persistCanvasAsset } from "../../../lib/canvas/asset-storage"
import {
  cleanupAssetResolutionFixtures,
  createAssetResolutionFixture,
  createBrokenAssetDataRoot,
} from "../../../lib/canvas/asset-storage.test-support"

const fixtureName = "lhy-runtime-asset-test.svg"
const fixturePath = join(process.cwd(), "public", "canvas-assets", fixtureName)
const videoFixtureName = "lhy-runtime-asset-test.mp4"
const videoFixturePath = join(
  process.cwd(),
  "public",
  "canvas-assets",
  videoFixtureName
)
const glbFixtureName = "lhy-runtime-asset-test.glb"
const gltfFixtureName = "lhy-runtime-asset-test.gltf"
const glbFixturePath = join(process.cwd(), "public", "canvas-assets", glbFixtureName)
const gltfFixturePath = join(process.cwd(), "public", "canvas-assets", gltfFixtureName)
const context = { params: Promise.resolve({ fileName: fixtureName }) }
const originalDataRoot = process.env.LHY_CANVAS_DATA_DIR
let dataRoot: string | undefined

afterEach(async () => {
  if (originalDataRoot === undefined) delete process.env.LHY_CANVAS_DATA_DIR
  else process.env.LHY_CANVAS_DATA_DIR = originalDataRoot
  await Promise.all([
    rm(fixturePath, { force: true }),
    rm(videoFixturePath, { force: true }),
    rm(glbFixturePath, { force: true }),
    rm(gltfFixturePath, { force: true }),
    ...(dataRoot ? [rm(dataRoot, { recursive: true, force: true })] : []),
  ])
  dataRoot = undefined
  await cleanupAssetResolutionFixtures()
})

describe("GET /canvas-assets/[fileName]", () => {
  it("serves assets created after the production build", async () => {
    const source = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" />'
    await mkdir(join(process.cwd(), "public", "canvas-assets"), { recursive: true })
    await writeFile(fixturePath, source, "utf8")

    const response = await GET(new Request(`http://localhost/canvas-assets/${fixtureName}`), context)

    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8")
    expect(response.headers.get("content-disposition")).toContain("attachment")
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'none'"
    )
    expect(response.headers.get("content-security-policy")).toContain("sandbox")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(await response.text()).toBe(source)
  })

  it("returns headers without a body for HEAD requests", async () => {
    await mkdir(join(process.cwd(), "public", "canvas-assets"), { recursive: true })
    await writeFile(fixturePath, "asset", "utf8")

    const response = await HEAD(new Request(`http://localhost/canvas-assets/${fixtureName}`, { method: "HEAD" }), context)

    expect(response.status).toBe(200)
    expect(response.headers.get("content-length")).toBe("5")
    expect(await response.text()).toBe("")
  })

  it("serves legacy canvas videos through GET and HEAD", async () => {
    const source = new Uint8Array([0, 0, 0, 20, 0x66, 0x74, 0x79, 0x70])
    await mkdir(join(process.cwd(), "public", "canvas-assets"), {
      recursive: true,
    })
    await writeFile(videoFixturePath, source)
    const videoContext = {
      params: Promise.resolve({ fileName: videoFixtureName }),
    }

    const getResponse = await GET(
      new Request(`http://localhost/canvas-assets/${videoFixtureName}`),
      videoContext
    )
    const headResponse = await HEAD(
      new Request(`http://localhost/canvas-assets/${videoFixtureName}`, {
        method: "HEAD",
      }),
      videoContext
    )

    expect(getResponse.status).toBe(200)
    expect(getResponse.headers.get("content-type")).toBe("video/mp4")
    expect(new Uint8Array(await getResponse.arrayBuffer())).toEqual(source)
    expect(headResponse.status).toBe(200)
    expect(headResponse.headers.get("content-length")).toBe(String(source.length))
    expect(await headResponse.text()).toBe("")
  })

  it("serves private image bytes through GET and HEAD", async () => {
    dataRoot = await mkdtemp(join(tmpdir(), "lhy-route-private-"))
    process.env.LHY_CANVAS_DATA_DIR = dataRoot
    const source = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
      "base64"
    )
    const stored = await persistCanvasAsset(
      { bytes: source, kind: "image", mimeType: "image/png" },
      { dataRoot, repositoryRoot: process.cwd() }
    )
    const privateContext = {
      params: Promise.resolve({ fileName: stored.fileName }),
    }

    const getResponse = await GET(
      new Request(`http://localhost${stored.url}`),
      privateContext
    )
    const headResponse = await HEAD(
      new Request(`http://localhost${stored.url}`, { method: "HEAD" }),
      privateContext
    )

    expect(getResponse.status).toBe(200)
    expect(getResponse.headers.get("content-type")).toBe("image/png")
    expect(Buffer.from(await getResponse.arrayBuffer())).toEqual(source)
    expect(headResponse.headers.get("content-length")).toBe(String(source.length))
    expect(await headResponse.text()).toBe("")
  })

  it("serves real private-first bytes and legacy fallback bytes", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
      "base64"
    )
    const fixture = await createAssetResolutionFixture({
      privateBytes: Buffer.concat([png, Buffer.from("route-private")]),
      legacyCollisionBytes: Buffer.concat([png, Buffer.from("route-collision")]),
      legacyOnlyBytes: Buffer.concat([png, Buffer.from("route-legacy")]),
      testName: "asset-route-reader",
    })
    const responseFor = (url: string) => {
      const fileName = url.slice("/canvas-assets/".length)
      return GET(new Request(`http://localhost${url}`), {
        params: Promise.resolve({ fileName }),
      })
    }

    const privateResponse = await responseFor(fixture.privateUrl)
    const legacyResponse = await responseFor(fixture.legacyOnlyUrl)

    expect(Buffer.from(await privateResponse.arrayBuffer())).toEqual(
      fixture.privateBytes
    )
    expect(Buffer.from(await legacyResponse.arrayBuffer())).toEqual(
      fixture.legacyOnlyBytes
    )
  })

  it("returns a redacted 500 for a broken private storage junction", async () => {
    const brokenRoot = await createBrokenAssetDataRoot("asset-route-broken")
    const response = await GET(
      new Request("http://localhost/canvas-assets/missing.png"),
      { params: Promise.resolve({ fileName: "missing.png" }) }
    )
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(text).not.toContain(brokenRoot)
    expect(text).toBe("Asset read failed")
  })

  it.each([
    [glbFixtureName, glbFixturePath, "model/gltf-binary"],
    [gltfFixtureName, gltfFixturePath, "model/gltf+json"],
  ])("serves legacy 3D asset %s through GET and HEAD", async (fileName, filePath, mimeType) => {
    const source = Buffer.from(`legacy-${fileName}`)
    await mkdir(join(process.cwd(), "public", "canvas-assets"), { recursive: true })
    await writeFile(filePath, source)
    const assetContext = { params: Promise.resolve({ fileName }) }

    const getResponse = await GET(
      new Request(`http://localhost/canvas-assets/${fileName}`),
      assetContext
    )
    const headResponse = await HEAD(
      new Request(`http://localhost/canvas-assets/${fileName}`, { method: "HEAD" }),
      assetContext
    )

    expect(getResponse.status).toBe(200)
    expect(getResponse.headers.get("content-type")).toBe(mimeType)
    expect(Buffer.from(await getResponse.arrayBuffer())).toEqual(source)
    expect(headResponse.status).toBe(200)
    expect(headResponse.headers.get("content-length")).toBe(String(source.length))
  })

  it("rejects traversal-style file names", async () => {
    const response = await GET(
      new Request("http://localhost/canvas-assets/secret.txt"),
      { params: Promise.resolve({ fileName: "../secret.txt" }) }
    )

    expect(response.status).toBe(404)
  })
})
