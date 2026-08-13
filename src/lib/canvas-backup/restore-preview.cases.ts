import { readdir } from "node:fs/promises"
import { join } from "node:path"

import { strFromU8, strToU8 } from "fflate"
import { afterEach, describe, expect, it } from "vitest"

import { inspectCanvasBackup } from "./archive"
import { createStoredCanvasBackup } from "./create"
import { previewCanvasRestore } from "./restore"
import {
  createPreRestoreBackup,
  hashLiveState,
  makeRestoreFixture,
  tamperOneByte,
} from "./restore-test-fixtures"
import { expectPortableValue, sha256 } from "./store-test-fixtures"
import { rewriteZip, singleFileZip, zipFiles } from "./test-fixtures"

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

describe("journaled canvas restore", () => {
  it("characterizes verified pre-restore archives as exact, read-only current snapshots", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-characterization-")
    cleanup.push(fixture.cleanup)
    const before = await hashLiveState(fixture.options.dataRoot ?? "")

    const backup = await createPreRestoreBackup(fixture.current.revision, fixture.options)

    expect(backup).toMatchObject({
      reason: "pre-restore",
      revision: fixture.current.revision,
      integrity: "verified",
    })
    expect(await hashLiveState(fixture.options.dataRoot ?? "")).toEqual(before)
  })

  it("previews an uploaded archive without changing current state or live assets", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-preview-")
    cleanup.push(fixture.cleanup)
    const before = await hashLiveState(fixture.options.dataRoot ?? "")

    const preview = await previewCanvasRestore(
      {
        source: { kind: "upload", bytes: fixture.target.bytes },
        browserBaseRevision: fixture.current.revision,
      },
      fixture.options
    )

    expect(preview).toMatchObject({
      targetRevision: fixture.target.manifest.revision,
      serverBaseRevision: fixture.current.revision,
      browserBaseRevision: fixture.current.revision,
      imageCount: 3,
      videoCount: 2,
      appVersion: "2.1.3",
      schemaVersion: "1.0.0",
    })
    expect(preview.token).toMatch(/^[A-Za-z0-9_-]{40,}$/)
    expect(JSON.stringify(preview.token)).not.toContain(preview.archiveSha256)
    expect(preview.canvas).toEqual(inspectCanvasBackup(fixture.target.bytes).canvas)
    expect(await hashLiveState(fixture.options.dataRoot ?? "")).toEqual(before)
    expectPortableValue(preview, fixture.options.dataRoot)
  })

  it("previews a verified stored backup and binds it to the current base", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-stored-")
    cleanup.push(fixture.cleanup)
    const stored = await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: fixture.current.revision },
      fixture.options
    )

    const preview = await previewCanvasRestore(
      {
        source: { kind: "stored", backupId: stored.backup.id },
        browserBaseRevision: fixture.current.revision,
      },
      fixture.options
    )

    expect(preview.targetRevision).toBe(fixture.current.revision)
    expect(preview.warnings).toContain("same-revision")
  })

  it("rejects an oversized upload before creating staging storage", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-compressed-limit-")
    cleanup.push(fixture.cleanup)

    await expect(
      previewCanvasRestore(
        {
          source: { kind: "upload", bytes: fixture.target.bytes },
          browserBaseRevision: fixture.current.revision,
        },
        {
          ...fixture.options,
          restoreLimits: { maxArchiveBytes: fixture.target.bytes.length - 1 },
        }
      )
    ).rejects.toMatchObject({ status: 413 })
    await expect(
      readdir(join(fixture.options.dataRoot ?? "", "data", "staging"))
    ).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("maps a tampered archive to a sanitized 422 and performs zero live writes", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-tamper-")
    cleanup.push(fixture.cleanup)
    const before = await hashLiveState(fixture.options.dataRoot ?? "")

    await expect(
      previewCanvasRestore(
        {
          source: { kind: "upload", bytes: tamperOneByte(fixture.target.bytes) },
          browserBaseRevision: fixture.current.revision,
        },
        fixture.options
      )
    ).rejects.toMatchObject({ code: "restore-archive-invalid", status: 422 })
    expect(await hashLiveState(fixture.options.dataRoot ?? "")).toEqual(before)
  })

  it("enforces central-directory and expanded-resource guards before staging", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-archive-guards-")
    cleanup.push(fixture.cleanup)
    const before = await hashLiveState(fixture.options.dataRoot ?? "")
    const cases = [
      { archive: singleFileZip("../escape"), restoreLimits: {} },
      {
        archive: zipFiles({ "A.txt": strToU8("a"), "a.txt": strToU8("b") }),
        restoreLimits: {},
      },
      { archive: fixture.target.bytes, restoreLimits: { maxFiles: 2 } },
      { archive: fixture.target.bytes, restoreLimits: { maxEntryBytes: 1 } },
      { archive: fixture.target.bytes, restoreLimits: { maxExpandedBytes: 1 } },
      { archive: fixture.target.bytes, restoreLimits: { maxCompressionRatio: 0 } },
    ]

    for (const testCase of cases) {
      await expect(
        previewCanvasRestore(
          {
            source: { kind: "upload", bytes: testCase.archive },
            browserBaseRevision: fixture.current.revision,
          },
          { ...fixture.options, restoreLimits: testCase.restoreLimits }
        )
      ).rejects.toMatchObject({ status: expect.toBeOneOf([413, 422]) })
    }
    expect(await hashLiveState(fixture.options.dataRoot ?? "")).toEqual(before)
    await expect(
      readdir(join(fixture.options.dataRoot ?? "", "data", "staging"))
    ).rejects.toMatchObject({ code: "ENOENT" })
  })

  it.each(["image/png", "video/mp4", "video/webm"])(
    "rejects recomputed manifest MIME substitution for %s with zero live writes",
    async (mime) => {
      const fixture = await makeRestoreFixture(`lhy-restore-mime-${mime.replace("/", "-")}-`)
      cleanup.push(fixture.cleanup)
      const before = await hashLiveState(fixture.options.dataRoot ?? "")
      const target = fixture.target.manifest.assets.find((asset) => asset.mime === mime)
      if (!target) throw new Error("synthetic target asset is missing")
      const replacement = strToU8("<html>synthetic replacement</html>")
      const tampered = rewriteZip(fixture.target.bytes, (files) => {
        files[target.path] = replacement
        const manifest = JSON.parse(strFromU8(files["manifest.json"]))
        const entry = manifest.assets.find((asset: { path: string }) => asset.path === target.path)
        entry.sha256 = sha256(replacement)
        entry.bytes = replacement.length
        files["manifest.json"] = strToU8(JSON.stringify(manifest))
      })

      await expect(
        previewCanvasRestore(
          {
            source: { kind: "upload", bytes: tampered },
            browserBaseRevision: fixture.current.revision,
          },
          fixture.options
        )
      ).rejects.toMatchObject({ code: "restore-archive-invalid", status: 422 })
      expect(await hashLiveState(fixture.options.dataRoot ?? "")).toEqual(before)
    }
  )

  it("rejects unsupported schema, broken version closure, and recomputed-hash SVG", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-semantic-guards-")
    cleanup.push(fixture.cleanup)
    const invalidSchema = rewriteZip(fixture.target.bytes, (files) => {
      const manifest = JSON.parse(strFromU8(files["manifest.json"]))
      manifest.schemaVersion = "2.0.0"
      files["manifest.json"] = strToU8(JSON.stringify(manifest))
    })
    const brokenGraph = rewriteZip(fixture.target.bytes, (files) => {
      const graph = JSON.parse(strFromU8(files["versions.json"]))
      graph.versions[0].parentVersionId = graph.versions[0].versionId
      const graphBytes = strToU8(JSON.stringify(graph))
      files["versions.json"] = graphBytes
      const manifest = JSON.parse(strFromU8(files["manifest.json"]))
      manifest.versions.sha256 = sha256(graphBytes)
      manifest.versions.bytes = graphBytes.length
      files["manifest.json"] = strToU8(JSON.stringify(manifest))
    })
    const image = fixture.target.manifest.assets.find((asset) => asset.kind === "image")
    if (!image) throw new Error("synthetic image is missing")
    const maliciousSvg = rewriteZip(fixture.target.bytes, (files) => {
      const svg = strToU8('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
      files[image.path] = svg
      const manifest = JSON.parse(strFromU8(files["manifest.json"]))
      const entry = manifest.assets.find((asset: { path: string }) => asset.path === image.path)
      entry.sha256 = sha256(svg)
      entry.bytes = svg.length
      files["manifest.json"] = strToU8(JSON.stringify(manifest))
    })

    for (const archive of [invalidSchema, brokenGraph, maliciousSvg]) {
      await expect(
        previewCanvasRestore(
          {
            source: { kind: "upload", bytes: archive },
            browserBaseRevision: fixture.current.revision,
          },
          fixture.options
        )
      ).rejects.toMatchObject({ code: "restore-archive-invalid", status: 422 })
    }
  })
})

