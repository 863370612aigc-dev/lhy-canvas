import { readdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { buildCanvasBackup } from "./archive"
import { createStoredCanvasBackup } from "./create"
import { publishCurrentCanvas, readCurrentCanvasState } from "./current-state"
import {
  commitCanvasRestore,
  previewCanvasRestore,
  readPendingCanvasRestore,
} from "./restore"
import {
  createPreRestoreBackup,
  hashLiveState,
  makeRestoreFixture,
} from "./restore-test-fixtures"
import {
  makeStoreCanvas,
  makeStoreVersions,
  PNG_BYTES,
  storeAssetResolver,
  VALID_MP4_BYTES,
} from "./store-test-fixtures"
import { backupArchivePath } from "./store"

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

describe("restore gate regressions", () => {
  it("removes an earlier new asset when a later asset cannot materialize", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-asset-cleanup-")
    cleanup.push(fixture.cleanup)
    const assetRoot = join(fixture.options.dataRoot ?? "", "data", "canvas-assets")
    const existingNames = new Set(await readdir(assetRoot))
    const changedPng = Buffer.concat([Buffer.from(PNG_BYTES), Buffer.from([1])])
    const changedMp4 = Buffer.concat([Buffer.from(VALID_MP4_BYTES), Buffer.from([1])])
    const target = await buildCanvasBackup({
      canvas: makeStoreCanvas("two-new-assets"),
      versions: makeStoreVersions(),
      appVersion: "2.1.3",
      createdAt: fixture.clock.now().toISOString(),
      reason: "manual",
      resolveLocalAsset: (url) => {
        if (url === "/canvas-assets/child.png") {
          return Promise.resolve({ bytes: changedPng, mimeType: "image/png" })
        }
        if (url === "/canvas-assets/clip.mp4") {
          return Promise.resolve({ bytes: changedMp4, mimeType: "video/mp4" })
        }
        return storeAssetResolver(url)
      },
    })
    const newAssets = target.manifest.assets.filter(
      (asset) => !existingNames.has(asset.path.slice("assets/".length))
    )
    const laterAsset = newAssets[1]
    if (!laterAsset) throw new Error("synthetic archive needs two new assets")
    await writeFile(
      join(assetRoot, laterAsset.path.slice("assets/".length)),
      Buffer.from("preexisting collision")
    )
    const preview = await previewCanvasRestore({
      source: { kind: "upload", bytes: target.bytes },
      browserBaseRevision: fixture.current.revision,
    }, fixture.options)
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    const before = await hashLiveState(fixture.options.dataRoot ?? "")

    await expect(commitCanvasRestore({
      token: preview.token,
      serverBaseRevision: fixture.current.revision,
      browserBaseRevision: fixture.current.revision,
      preRestoreBackupId: preRestore.id,
    }, fixture.options)).rejects.toBeInstanceOf(Error)

    expect(await hashLiveState(fixture.options.dataRoot ?? "")).toEqual(before)
    expect((await readCurrentCanvasState(fixture.options))?.revision)
      .toBe(fixture.current.revision)
  })

  it("revalidates a divergent browser safety backup before commit", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-safety-recheck-")
    cleanup.push(fixture.cleanup)
    const browser = await publishCurrentCanvas({
      baseRevision: fixture.current.revision,
      acknowledgement: "restore",
      canvas: makeStoreCanvas("divergent-browser"),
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
    await rm(backupArchivePath("manual", safety.backup.id, fixture.options))
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    const before = await hashLiveState(fixture.options.dataRoot ?? "")

    await expect(commitCanvasRestore({
      token: preview.token,
      serverBaseRevision: fixture.current.revision,
      browserBaseRevision: browser.revision,
      preRestoreBackupId: preRestore.id,
    }, fixture.options)).rejects.toMatchObject({
      code: "browser-base-not-preserved",
      status: 409,
    })

    expect(await hashLiveState(fixture.options.dataRoot ?? "")).toEqual(before)
    expect(await readPendingCanvasRestore(fixture.options)).toBeNull()
  })
})
