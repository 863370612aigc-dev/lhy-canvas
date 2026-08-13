import { createHash } from "node:crypto"
import { lstat, readFile, readdir } from "node:fs/promises"
import { join } from "node:path"

import { buildCanvasBackup } from "./archive"
import { createStoredCanvasBackup } from "./create"
import { publishCurrentCanvas } from "./current-state"
import {
  createMutableClock,
  makeStoreCanvas,
  makeStoreVersions,
  makeTemporaryStore,
  storeAssetResolver,
} from "./store-test-fixtures"
import type { RestoreServiceOptions } from "./restore-contract"

export async function makeRestoreFixture(prefix: string) {
  const temporary = await makeTemporaryStore(prefix)
  const clock = createMutableClock("2026-08-12T09:00:00.000Z")
  const options: RestoreServiceOptions = {
    ...temporary.options,
    now: clock.now,
    restoreTokenTtlMs: 60_000,
  }
  const current = await publishCurrentCanvas(
    {
      baseRevision: null,
      acknowledgement: "browser-new",
      canvas: makeStoreCanvas("A"),
      versions: makeStoreVersions(),
    },
    options
  )
  const target = await buildCanvasBackup({
    canvas: makeStoreCanvas("B"),
    versions: makeStoreVersions(),
    appVersion: "2.1.3",
    createdAt: clock.now().toISOString(),
    reason: "manual",
    resolveLocalAsset: storeAssetResolver,
  })
  return { ...temporary, clock, options, current, target }
}

export async function createPreRestoreBackup(
  revision: string,
  options: RestoreServiceOptions
) {
  const result = await createStoredCanvasBackup(
    { reason: "pre-restore", expectedRevision: revision },
    options
  )
  if (result.outcome !== "created") throw new Error("pre-restore fixture was not created")
  return result.backup
}

export async function hashLiveState(dataRoot: string) {
  const roots = [
    join(dataRoot, "data", "current"),
    join(dataRoot, "data", "canvas-assets"),
  ]
  const hashes: string[] = []
  for (const root of roots) {
    try {
      for (const name of (await readdir(root)).sort()) {
        const path = join(root, name)
        const entry = await lstat(path)
        if (!entry.isFile() || entry.isSymbolicLink()) continue
        const hash = createHash("sha256").update(await readFile(path)).digest("hex")
        hashes.push(`${name}:${hash}`)
      }
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error
    }
  }
  return hashes
}

export function tamperOneByte(bytes: Uint8Array) {
  const copy = bytes.slice()
  copy[Math.floor(copy.length / 2)] ^= 1
  return copy
}
