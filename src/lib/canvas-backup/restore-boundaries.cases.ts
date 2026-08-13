import { readFile, readdir } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { buildCanvasBackup, inspectCanvasBackup } from "./archive"
import { createStoredCanvasBackup } from "./create"
import { publishCurrentCanvas, readCurrentCanvasState } from "./current-state"
import {
  commitCanvasRestore,
  continueCanvasRestore,
  previewCanvasRestore,
  readPendingCanvasRestore,
} from "./restore"
import {
  createPreRestoreBackup,
  makeRestoreFixture,
} from "./restore-test-fixtures"
import {
  makeStoreCanvas,
  makeStoreVersions,
  PNG_BYTES,
  sha256,
  storeAssetResolver,
} from "./store-test-fixtures"

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

describe("restore safety boundaries", () => {
  it("accepts a divergent browser base only with its verified safety backup", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-divergent-safe-")
    cleanup.push(fixture.cleanup)
    const browser = await publishCurrentCanvas({
      baseRevision: fixture.current.revision,
      acknowledgement: "restore",
      canvas: makeStoreCanvas("B"),
      versions: makeStoreVersions(),
    }, fixture.options)
    const safety = await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: browser.revision },
      fixture.options
    )
    await publishCurrentCanvas({
      baseRevision: browser.revision,
      acknowledgement: "restore",
      canvas: makeStoreCanvas("A"),
      versions: makeStoreVersions(),
    }, fixture.options)

    const preview = await previewCanvasRestore({
      source: { kind: "upload", bytes: fixture.target.bytes },
      browserBaseRevision: browser.revision,
      browserSafetyBackupId: safety.backup.id,
    }, fixture.options)

    expect(preview.conflicts).toEqual(["browser-server-revision"])
    expect(preview.browserBaseRevision).toBe(browser.revision)
  })

  it("rejects a non-pre-restore backup and a stale server CAS", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-cas-")
    cleanup.push(fixture.cleanup)
    const preview = await previewCanvasRestore({
      source: { kind: "upload", bytes: fixture.target.bytes },
      browserBaseRevision: fixture.current.revision,
    }, fixture.options)
    const manual = await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: fixture.current.revision },
      fixture.options
    )
    await expect(commitCanvasRestore({
      token: preview.token,
      serverBaseRevision: fixture.current.revision,
      browserBaseRevision: fixture.current.revision,
      preRestoreBackupId: manual.backup.id,
    }, fixture.options)).rejects.toMatchObject({ code: "pre-restore-backup-required" })
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    await publishCurrentCanvas({
      baseRevision: fixture.current.revision,
      acknowledgement: "restore",
      canvas: makeStoreCanvas("C"),
      versions: makeStoreVersions(),
    }, fixture.options)

    await expect(commitCanvasRestore({
      token: preview.token,
      serverBaseRevision: fixture.current.revision,
      browserBaseRevision: fixture.current.revision,
      preRestoreBackupId: preRestore.id,
    }, fixture.options)).rejects.toMatchObject({ code: "current-revision-conflict" })
  })

  it("does not overwrite equal-hash assets and preserves old names for changed bytes", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-assets-")
    cleanup.push(fixture.cleanup)
    const assetRoot = join(fixture.options.dataRoot ?? "", "data", "canvas-assets")
    const before = await assetHashes(assetRoot)
    const changedPng = PNG_BYTES.slice()
    changedPng[changedPng.length - 1] ^= 1
    const target = await buildCanvasBackup({
      canvas: makeStoreCanvas("changed-asset"),
      versions: makeStoreVersions(),
      appVersion: "2.1.3",
      createdAt: fixture.clock.now().toISOString(),
      reason: "manual",
      resolveLocalAsset: (url) => url === "/canvas-assets/child.png"
        ? Promise.resolve({ bytes: changedPng, mimeType: "image/png" })
        : storeAssetResolver(url),
    })
    const preview = await previewCanvasRestore({
      source: { kind: "upload", bytes: target.bytes },
      browserBaseRevision: fixture.current.revision,
    }, fixture.options)
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    await commitCanvasRestore({
      token: preview.token,
      serverBaseRevision: fixture.current.revision,
      browserBaseRevision: fixture.current.revision,
      preRestoreBackupId: preRestore.id,
    }, fixture.options)

    const after = await assetHashes(assetRoot)
    for (const [name, digest] of Object.entries(before)) expect(after[name]).toBe(digest)
    expect(Object.keys(after)).toHaveLength(Object.keys(before).length + 1)
    expect(after[`${sha256(changedPng)}.png`]).toBe(sha256(changedPng))
    const inspected = inspectCanvasBackup(target.bytes)
    for (const mime of ["video/mp4", "video/webm"]) {
      const asset = target.manifest.assets.find((entry) => entry.mime === mime)
      if (!asset) throw new Error("synthetic video asset is missing")
      expect(await readFile(join(assetRoot, asset.path.slice("assets/".length))))
        .toEqual(Buffer.from(inspected.assets.get(asset.path) ?? []))
    }
  })

  it("continues idempotently after current publish but before journal transition", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-publish-interrupt-")
    cleanup.push(fixture.cleanup)
    const preview = await previewCanvasRestore({
      source: { kind: "upload", bytes: fixture.target.bytes },
      browserBaseRevision: fixture.current.revision,
    }, fixture.options)
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    await expect(commitCanvasRestore({
      token: preview.token,
      serverBaseRevision: fixture.current.revision,
      browserBaseRevision: fixture.current.revision,
      preRestoreBackupId: preRestore.id,
    }, {
      ...fixture.options,
      afterRestoreCurrentPublish: () => {
        throw new Error("simulated post-publish termination")
      },
    })).rejects.toThrow("simulated post-publish termination")
    const pending = await readPendingCanvasRestore(fixture.options)
    expect(pending?.phase).toBe("staged")
    expect((await readCurrentCanvasState(fixture.options))?.revision).toBe(preview.targetRevision)

    const continued = await continueCanvasRestore(
      { journalId: pending?.id ?? "missing" },
      fixture.options
    )
    expect(continued.journal.phase).toBe("server-committed")
  })
})

async function assetHashes(root: string) {
  const result: Record<string, string> = {}
  for (const name of await readdir(root)) {
    result[name] = sha256(await readFile(join(root, name)))
  }
  return result
}
