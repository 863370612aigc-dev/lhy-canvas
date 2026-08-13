import { rm } from "node:fs/promises"
import { join } from "node:path"

import {
  CanvasAssetError,
  persistCanvasAsset,
  readCanvasAssetUrl,
} from "../canvas/asset-storage"
import {
  assertSafeUserDataPath,
  inspectUserDataArea,
} from "../canvas/user-data-root"
import type { InspectedCanvasBackup } from "./archive"
import {
  parseStoredCurrentCanvasState,
  readCurrentCanvasState,
  type StoredCurrentCanvasState,
} from "./current-state"
import { stableStringify } from "./schema"
import {
  atomicWriteStoreFile,
  currentStateFilePath,
  storeNow,
  withCanvasBackupWriter,
} from "./store"
import { RestoreServiceError, type RestoreServiceOptions } from "./restore-contract"
import { rehydrateRuntimeVersions } from "./version-graph"

export async function publishInspectedRestore(
  inspected: InspectedCanvasBackup,
  expectedBaseRevision: string,
  options: RestoreServiceOptions
): Promise<{ readonly state: StoredCurrentCanvasState; readonly changed: boolean }> {
  return withCanvasBackupWriter(options, async () => {
    const current = await readCurrentCanvasState(options)
    if (current?.revision === inspected.revision) return { state: current, changed: false }
    if (current?.revision !== expectedBaseRevision) {
      throw new RestoreServiceError(
        "current-revision-conflict",
        "本机画布版本已变化",
        409
      )
    }
    const state = await materializeRestore(inspected, options)
    return { state, changed: true }
  })
}

async function materializeRestore(
  inspected: InspectedCanvasBackup,
  options: RestoreServiceOptions
): Promise<StoredCurrentCanvasState> {
  const createdPaths: string[] = []
  try {
    for (const asset of inspected.manifest.assets) {
      const bytes = inspected.assets.get(asset.path)
      if (!bytes) throw new Error("validated restore asset is missing")
      const expectedName = asset.path.slice("assets/".length)
      const expectedUrl = `/canvas-assets/${expectedName}`
      let existed = false
      try {
        existed = (await readCanvasAssetUrl(expectedUrl, options)).source === "private"
      } catch (error) {
        if (!(error instanceof CanvasAssetError) || error.code !== "asset-not-found") {
          throw error
        }
      }
      const stored = await persistCanvasAsset(
        { bytes, kind: asset.kind, mimeType: asset.mime },
        options
      )
      if (stored.fileName !== expectedName || stored.sha256 !== asset.sha256) {
        throw new Error("validated restore asset identity changed")
      }
      if (!existed) {
        const assetRoot = await inspectUserDataArea("asset", options)
        const storedPath = join(assetRoot, stored.fileName)
        await assertSafeUserDataPath(storedPath, options)
        createdPaths.push(storedPath)
      }
    }
    const state = parseStoredCurrentCanvasState({
      format: "lhy-canvas-current-state",
      schemaVersion: 1,
      revision: inspected.revision,
      updatedAt: storeNow(options).toISOString(),
      canvas: inspected.canvas,
      versions: rehydrateRuntimeVersions(inspected.canvas),
      graph: inspected.graph,
    })
    await atomicWriteStoreFile(currentStateFilePath(options), stableStringify(state), options)
    return state
  } catch {
    try {
      await Promise.all(createdPaths.map((path) => rm(path, { force: true })))
    } catch {
      throw new RestoreServiceError(
        "restore-materialization-failed",
        "无法回收未完成的恢复素材",
        500
      )
    }
    throw new RestoreServiceError(
      "restore-materialization-failed",
      "无法把恢复素材写入安全存储",
      500
    )
  }
}
