import { createHash } from "node:crypto"
import { execFile } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { promisify } from "node:util"

import { strFromU8, strToU8 } from "fflate"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildCanvasBackup,
  inspectCanvasBackup,
  type BuiltCanvasBackup,
} from "./archive"
import { BackupContractError, stableStringify } from "./schema"
import {
  FIXED_CREATED_AT,
  MP4_BYTES,
  PNG_BYTES,
  WEBM_BYTES,
  localResolver,
  makeCanvas,
  makeVersions,
  rewriteZip,
} from "./test-fixtures"
import { computeCanvasRevision } from "./version-graph"

const execFileAsync = promisify(execFile)
const cleanupRoots: string[] = []

afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(cleanupRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function build(overrides: Partial<Parameters<typeof buildCanvasBackup>[0]> = {}) {
  return buildCanvasBackup({
    canvas: makeCanvas(),
    versions: makeVersions(),
    appVersion: "2.1.3",
    createdAt: FIXED_CREATED_AT,
    reason: "manual",
    resolveLocalAsset: localResolver,
    ...overrides,
  })
}

function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex")
}

async function expectCode(value: Promise<unknown>, code: string) {
  await expect(value).rejects.toEqual(expect.objectContaining<Partial<BackupContractError>>({ code }))
}

function assetByMime(built: BuiltCanvasBackup, mime: string) {
  const asset = built.manifest.assets.find((entry) => entry.mime === mime)
  if (!asset) throw new Error(`missing fixture asset ${mime}`)
  return asset
}

describe("single-canvas backup archive", () => {
  it("round-trips deterministic document, graph, image, MP4, and WebM bytes", async () => {
    const first = await build()
    const second = await build()
    const inspected = inspectCanvasBackup(first.bytes)

    expect(first.bytes).toEqual(second.bytes)
    expect(inspected.manifest).toEqual(first.manifest)
    expect(inspected.revision).toBe(first.manifest.revision)
    expect(inspected.graph.mediaReferences).toHaveLength(5)
    expect(inspected.assets.get(assetByMime(first, "image/png").path)).toEqual(PNG_BYTES)
    expect(inspected.assets.get(assetByMime(first, "video/mp4").path)).toEqual(MP4_BYTES)
    expect(inspected.assets.get(assetByMime(first, "video/webm").path)).toEqual(WEBM_BYTES)
    const textRecord = inspected.canvas.records.find((record) => record.id === "shape:text")
    expect((textRecord?.props as { text: string }).text).toBe("SYNTHETIC_TEXT_ß\r\nline two")
  })

  it("rewrites all canvas and graph media sources to content-addressed local URLs", async () => {
    const built = await build()
    const inspected = inspectCanvasBackup(built.bytes)
    const serialized = JSON.stringify({ canvas: inspected.canvas, graph: inspected.graph })

    expect(serialized).not.toContain("data:image")
    expect(serialized).not.toContain("data:video")
    expect(serialized).not.toContain("/canvas-assets/child.png")
    expect(serialized).not.toContain("/canvas-assets/clip.mp4")
    for (const asset of built.manifest.assets) {
      expect(serialized).toContain(`/canvas-assets/${asset.sha256}.${asset.path.split(".").at(-1)}`)
    }
  })

  it("retains only safe original same-origin URLs in the manifest", async () => {
    const built = await build()
    const originals = built.manifest.assets.flatMap((asset) =>
      asset.originalUrl ? [asset.originalUrl] : []
    )

    expect(originals.sort()).toEqual([
      "/canvas-assets/child.png",
      "/canvas-assets/clip.mp4",
    ])
    expect(JSON.stringify(built.manifest)).not.toContain("data:")
  })

  it("uses the persisted graph for an identical revision after fresh import and child process", async () => {
    const built = await build()
    const root = await mkdtemp(join(tmpdir(), "lhy-backup-restart-"))
    cleanupRoots.push(root)
    const archivePath = join(root, "roundtrip.zip")
    await writeFile(archivePath, built.bytes)

    vi.resetModules()
    const restartedModule = await import("./archive")
    const restarted = restartedModule.inspectCanvasBackup(
      new Uint8Array(await readFile(archivePath))
    )
    expect(restarted.revision).toBe(built.manifest.revision)

    const fixture = resolve(
      process.cwd(),
      "src/lib/canvas-backup/fixtures/reload-archive.mjs"
    )
    const child = await execFileAsync(process.execPath, [fixture, archivePath], {
      cwd: process.cwd(),
    })
    const result = JSON.parse(child.stdout) as {
      revision: string
      manifestRevision: string
      persistedVersionIds: string[]
      persistedVersionsSha256: string
      videos: Array<{ sha256: string; bytes: number }>
    }
    expect(result.revision).toBe(result.manifestRevision)
    expect(result.revision).toBe(built.manifest.revision)
    expect(result.persistedVersionIds).toEqual([
      "imported-synthetic",
      "version-child",
      "version-parent",
    ])
    expect(result.persistedVersionsSha256).toMatch(/^[a-f0-9]{64}$/)
    expect(result.videos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sha256: sha256(MP4_BYTES), bytes: MP4_BYTES.length }),
        expect.objectContaining({ sha256: sha256(WEBM_BYTES), bytes: WEBM_BYTES.length }),
      ])
    )
  })

  it("rejects every remote URL before calling any local resolver or fetch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const resolver = vi.fn(localResolver)
    const canvas = makeCanvas()
    const child = canvas.records.find((record) => record.id === "asset:child")!
    child.props = { ...(child.props as object), src: "https://example.invalid/a.png" }
    const versions = makeVersions().map((version) =>
      version.versionId === "version-child"
        ? { ...version, src: "https://example.invalid/a.png" }
        : version
    )

    await expectCode(build({ canvas, versions, resolveLocalAsset: resolver }), "remote-asset")
    expect(resolver).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("consumes an exact browser-owned blob byte map without sending blob URLs to the server resolver", async () => {
    const blobUrl = "blob:http://localhost/synthetic-image"
    const canvas = makeCanvas()
    const child = canvas.records.find((record) => record.id === "asset:child")!
    child.props = { ...(child.props as object), src: blobUrl }
    const versions = makeVersions().map((version) =>
      version.versionId === "version-child" ? { ...version, src: blobUrl } : version
    )
    const resolver = vi.fn(localResolver)

    const built = await build({
      canvas,
      versions,
      resolveLocalAsset: resolver,
      browserOwnedAssetBytes: new Map([
        [blobUrl, { bytes: PNG_BYTES, mimeType: "image/png", sha256: sha256(PNG_BYTES) }],
      ]),
    })

    expect(inspectCanvasBackup(built.bytes).assets.get(assetByMime(built, "image/png").path)).toEqual(
      PNG_BYTES
    )
    expect(resolver.mock.calls).toEqual([["/canvas-assets/clip.mp4"]])
  })

  it("rejects a missing browser-owned blob before calling the server resolver", async () => {
    const blobUrl = "blob:http://localhost/missing-image"
    const canvas = makeCanvas()
    const child = canvas.records.find((record) => record.id === "asset:child")!
    child.props = { ...(child.props as object), src: blobUrl }
    const versions = makeVersions().map((version) =>
      version.versionId === "version-child" ? { ...version, src: blobUrl } : version
    )
    const resolver = vi.fn(localResolver)

    await expectCode(
      build({ canvas, versions, resolveLocalAsset: resolver, browserOwnedAssetBytes: new Map() }),
      "unresolved-embedded-asset"
    )
    expect(resolver).not.toHaveBeenCalled()
  })

  it.each([
    [
      "declared MIME mismatch",
      { bytes: PNG_BYTES, mimeType: "image/jpeg", sha256: sha256(PNG_BYTES) },
      "asset-mime-mismatch",
    ],
    [
      "declared hash mismatch",
      { bytes: PNG_BYTES, mimeType: "image/png", sha256: "0".repeat(64) },
      "asset-hash-mismatch",
    ],
    [
      "active SVG bytes",
      {
        bytes: strToU8('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'),
        mimeType: "image/svg+xml",
      },
      "requires-rasterization",
    ],
  ])("rejects browser-owned blob %s without resolving the blob on the server", async (_label, supplied, code) => {
    const blobUrl = "blob:http://localhost/invalid-image"
    const canvas = makeCanvas()
    const child = canvas.records.find((record) => record.id === "asset:child")!
    child.props = { ...(child.props as object), src: blobUrl }
    const versions = makeVersions().map((version) =>
      version.versionId === "version-child" ? { ...version, src: blobUrl } : version
    )
    const resolver = vi.fn(localResolver)

    await expectCode(
      build({
        canvas,
        versions,
        resolveLocalAsset: resolver,
        browserOwnedAssetBytes: new Map([[blobUrl, supplied]]),
      }),
      code
    )
    expect(resolver.mock.calls).toEqual([["/canvas-assets/clip.mp4"]])
    expect(resolver.mock.calls.flat()).not.toContain(blobUrl)
  })

  it("preflights a mixed blob, local, and remote source set before either byte source is consumed", async () => {
    const blobUrl = "blob:http://localhost/synthetic-image"
    const remoteUrl = "https://example.invalid/remote-image.png"
    const canvas = makeCanvas()
    const child = canvas.records.find((record) => record.id === "asset:child")!
    child.props = { ...(child.props as object), src: blobUrl }
    const imported = canvas.records.find((record) => record.id === "asset:imported")!
    imported.props = { ...(imported.props as object), src: remoteUrl }
    const versions = makeVersions().map((version) =>
      version.versionId === "version-child"
        ? { ...version, src: blobUrl }
        : version.versionId === "imported-synthetic"
          ? { ...version, src: remoteUrl }
          : version
    )
    const resolver = vi.fn(localResolver)

    await expectCode(
      build({
        canvas,
        versions,
        resolveLocalAsset: resolver,
        browserOwnedAssetBytes: new Map([[blobUrl, PNG_BYTES]]),
      }),
      "remote-asset"
    )
    expect(resolver).not.toHaveBeenCalled()
  })

  it("does not read session, environment, workspace, or arbitrary config canaries", async () => {
    vi.stubEnv("LHY_CANVAS_SECRET_CANARY", "ENV_SECRET_CANARY")
    const canvas = makeCanvas({ includeSession: true })
    canvas.records.push({
      id: "agent:secret",
      typeName: "agent_task",
      apiKey: "SESSION_SECRET_CANARY",
    })
    ;(canvas as Record<string, unknown>).workspaceConfig = {
      absolutePath: "C:\\private\\workspace",
      token: "WORKSPACE_SECRET_CANARY",
    }
    const built = await build({ canvas })
    const serialized = Buffer.from(built.bytes).toString("base64")
    const inspected = JSON.stringify(inspectCanvasBackup(built.bytes))

    expect(serialized).not.toContain(Buffer.from("ENV_SECRET_CANARY").toString("base64"))
    expect(inspected).not.toContain("ENV_SECRET_CANARY")
    expect(inspected).not.toContain("SESSION_SECRET_CANARY")
    expect(inspected).not.toContain("WORKSPACE_SECRET_CANARY")
    expect(inspected).not.toContain("agent_task")
  })

  it("sanitizes local resolver failures instead of exposing paths", async () => {
    await expect(
      build({
        resolveLocalAsset: async () => {
          throw new Error("C:\\private\\user\\secret.png")
        },
      })
    ).rejects.toMatchObject({
      code: "unresolved-asset",
      message: "Local canvas asset could not be resolved",
    })
  })

  it("rejects declared MIME disagreement before archiving", async () => {
    await expectCode(
      build({
        resolveLocalAsset: async (url) => {
          const resolved = await localResolver(url)
          return url.endsWith("child.png") ? { ...resolved, mimeType: "image/jpeg" } : resolved
        },
      }),
      "asset-mime-mismatch"
    )
  })

  it("rejects SVG media with a typed rasterization requirement", async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>'
    const canvas = makeCanvas()
    const asset = canvas.records.find((record) => record.id === "asset:child")!
    asset.props = {
      ...(asset.props as object),
      mimeType: "image/svg+xml",
      src: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
    }
    const versions = makeVersions().map((version) =>
      version.versionId === "version-child"
        ? { ...version, src: (asset.props as { src: string }).src }
        : version
    )

    await expectCode(build({ canvas, versions }), "requires-rasterization")
  })

  it.each([
    ["script", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    ["event handler", '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'],
    [
      "external reference",
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.invalid/pixel.png"/></svg>',
    ],
  ])("rejects recomputed-hash malicious SVG with %s", async (_label, svg) => {
    const built = await build()
    const target = assetByMime(built, "image/png")
    const replacement = strToU8(svg)
    const replacementHash = sha256(replacement)
    const replacementPath = `assets/${replacementHash}.png`
    const oldUrl = `/canvas-assets/${target.sha256}.png`
    const replacementUrl = `/canvas-assets/${replacementHash}.png`
    const tampered = rewriteZip(built.bytes, (files) => {
      delete files[target.path]
      files[replacementPath] = replacement

      const canvas = JSON.parse(strFromU8(files["canvas.tldr"]))
      const graph = JSON.parse(strFromU8(files["versions.json"]))
      const rewrittenCanvas = JSON.parse(JSON.stringify(canvas).replaceAll(oldUrl, replacementUrl))
      const rewrittenGraph = JSON.parse(JSON.stringify(graph).replaceAll(oldUrl, replacementUrl))
      const canvasBytes = strToU8(stableStringify(rewrittenCanvas))
      const graphBytes = strToU8(stableStringify(rewrittenGraph))
      files["canvas.tldr"] = canvasBytes
      files["versions.json"] = graphBytes

      const manifest = JSON.parse(strFromU8(files["manifest.json"]))
      const entry = manifest.assets.find((item: { path: string }) => item.path === target.path)
      entry.path = replacementPath
      entry.sha256 = replacementHash
      entry.bytes = replacement.length
      manifest.canvas.sha256 = sha256(canvasBytes)
      manifest.canvas.bytes = canvasBytes.length
      manifest.versions.sha256 = sha256(graphBytes)
      manifest.versions.bytes = graphBytes.length
      manifest.revision = computeCanvasRevision(rewrittenCanvas, rewrittenGraph)
      files["manifest.json"] = strToU8(stableStringify(manifest))
    })

    await expectCode(
      Promise.resolve().then(() => inspectCanvasBackup(tampered)),
      "requires-rasterization"
    )
  })

  it.each(["image/png", "video/mp4", "video/webm"])(
    "detects SHA-256 tamper for %s",
    async (mime) => {
      const built = await build()
      const target = assetByMime(built, mime)
      const tampered = rewriteZip(built.bytes, (files) => {
        const bytes = files[target.path].slice()
        bytes[bytes.length - 1] ^= 1
        files[target.path] = bytes
      })
      await expectCode(Promise.resolve().then(() => inspectCanvasBackup(tampered)), "asset-hash-mismatch")
    }
  )

  it.each(["image/png", "video/mp4", "video/webm"])(
    "detects MIME tamper for %s even with a matching substituted hash",
    async (mime) => {
      const built = await build()
      const target = assetByMime(built, mime)
      const replacement = strToU8("<html>synthetic</html>")
      const tampered = rewriteZip(built.bytes, (files) => {
        files[target.path] = replacement
        const manifest = JSON.parse(strFromU8(files["manifest.json"]))
        const entry = manifest.assets.find((item: { path: string }) => item.path === target.path)
        entry.sha256 = sha256(replacement)
        entry.bytes = replacement.length
        files["manifest.json"] = strToU8(JSON.stringify(manifest))
      })
      await expectCode(Promise.resolve().then(() => inspectCanvasBackup(tampered)), "asset-mime-mismatch")
    }
  )

  it("rejects a generic ISO-BMFF major brand as MP4 video", async () => {
    const genericIsoBmff = Uint8Array.from(
      Buffer.from("000000186674797069736f6d0000000069736f6d6d703432", "hex")
    )

    await expectCode(
      build({
        resolveLocalAsset: (url) =>
          url === "/canvas-assets/clip.mp4"
            ? Promise.resolve({ bytes: genericIsoBmff, mimeType: "video/mp4" })
            : localResolver(url),
      }),
      "asset-mime-mismatch"
    )
  })

  it("rejects manifest extras, undeclared archive entries, and missing declared entries", async () => {
    const built = await build()
    const manifestExtra = rewriteZip(built.bytes, (files) => {
      const manifest = JSON.parse(strFromU8(files["manifest.json"]))
      manifest.workspace = "not-allowlisted"
      files["manifest.json"] = strToU8(JSON.stringify(manifest))
    })
    await expectCode(Promise.resolve().then(() => inspectCanvasBackup(manifestExtra)), "manifest-invalid")

    const archiveExtra = rewriteZip(built.bytes, (files) => {
      files["extra.txt"] = strToU8("extra")
    })
    await expectCode(Promise.resolve().then(() => inspectCanvasBackup(archiveExtra)), "archive-entry-set")

    const missing = rewriteZip(built.bytes, (files) => {
      delete files[assetByMime(built, "video/webm").path]
    })
    await expectCode(Promise.resolve().then(() => inspectCanvasBackup(missing)), "archive-entry-set")

    const remoteOriginal = rewriteZip(built.bytes, (files) => {
      const manifest = JSON.parse(strFromU8(files["manifest.json"]))
      manifest.assets[0].originalUrl = "https://example.invalid/secret.png"
      files["manifest.json"] = strToU8(JSON.stringify(manifest))
    })
    await expectCode(
      Promise.resolve().then(() => inspectCanvasBackup(remoteOriginal)),
      "unsupported-asset-source"
    )
  })

  it("enforces canvas just-below/at/just-above its configurable limit", async () => {
    const baseline = await build()
    const canvasBytes = Buffer.byteLength(JSON.stringify(baseline.canvas), "utf8")
    await expectCode(
      build({ limits: { maxCanvasBytes: canvasBytes - 1 } }),
      "canvas-size-limit"
    )
    await expect(build({ limits: { maxCanvasBytes: canvasBytes } })).resolves.toBeDefined()
    await expect(build({ limits: { maxCanvasBytes: canvasBytes + 1 } })).resolves.toBeDefined()
  })
})
