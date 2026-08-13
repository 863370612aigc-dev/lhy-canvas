import assert from "node:assert/strict"

import { createServer } from "vite"

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true },
})

try {
  const archive = await server.ssrLoadModule("/src/lib/canvas-backup/archive.ts")
  const fixtures = await server.ssrLoadModule("/src/lib/canvas-backup/test-fixtures.ts")
  const paths = await server.ssrLoadModule("/src/lib/canvas-backup/paths.ts")

  {
    const canvas = fixtures.makeCanvas()
    const child = canvas.records.find((record) => record.id === "asset:child")
    child.props = { ...child.props, src: "https://example.invalid/a.png" }
    const versions = fixtures
      .makeVersions()
      .map((version) =>
        version.versionId === "version-child"
          ? { ...version, src: "https://example.invalid/a.png" }
          : version
      )
    const resolverCalls = []
    let code = "none"
    try {
      await archive.buildCanvasBackup({
        canvas,
        versions,
        appVersion: "2.1.3",
        createdAt: fixtures.FIXED_CREATED_AT,
        reason: "manual",
        resolveLocalAsset: (url) => {
          resolverCalls.push(url)
          return fixtures.localResolver(url)
        },
      })
    } catch (error) {
      code = error.code
    }
    assert.equal(code, "remote-asset")
    assert.deepEqual(resolverCalls, [])
    console.log(JSON.stringify({ scenario: "remote-preflight", code, resolverCalls }))
  }

  {
    const blobUrl = "blob:http://localhost/synthetic-image"
    const canvas = fixtures.makeCanvas()
    const child = canvas.records.find((record) => record.id === "asset:child")
    child.props = { ...child.props, src: blobUrl }
    const versions = fixtures
      .makeVersions()
      .map((version) =>
        version.versionId === "version-child" ? { ...version, src: blobUrl } : version
      )
    const resolverCalls = []
    const built = await archive.buildCanvasBackup({
      canvas,
      versions,
      appVersion: "2.1.3",
      createdAt: fixtures.FIXED_CREATED_AT,
      reason: "manual",
      browserOwnedAssetBytes: new Map([
        [blobUrl, { bytes: fixtures.PNG_BYTES, mimeType: "image/png" }],
      ]),
      resolveLocalAsset: (url) => {
        resolverCalls.push(url)
        return fixtures.localResolver(url)
      },
    })
    assert.deepEqual(resolverCalls, ["/canvas-assets/clip.mp4"])
    assert.equal(resolverCalls.includes(blobUrl), false)
    assert.ok(built.bytes.length > 0)
    console.log(
      JSON.stringify({
        scenario: "browser-blob-map",
        archived: true,
        resolverCalls,
        blobPassedToServerResolver: resolverCalls.includes(blobUrl),
        archiveBytes: built.bytes.length,
      })
    )
  }

  for (const name of [
    "COM\u00B9.txt",
    "COM\u00B2",
    "COM\u00B3.log",
    "LPT\u00B9.txt",
    "LPT\u00B2",
    "LPT\u00B3.log",
  ]) {
    let code = "none"
    try {
      paths.validateArchiveEntryPath(name)
    } catch (error) {
      code = error.code
    }
    assert.equal(code, "invalid-path")
    console.log(JSON.stringify({ scenario: "windows-superscript-device", name, code }))
  }
} finally {
  await server.close()
}
