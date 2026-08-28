import { readFile, rm } from "node:fs/promises"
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
import { ensureCanvasBackupArea, inspectCanvasBackupArea } from "./project-scope"
import {
  buildCanvasBackup,
  inspectCanvasBackup,
  type BrowserOwnedAssetByteMap,
  type BuiltCanvasBackup,
} from "./archive"
import {
  CanvasBackupStoreError,
  DEFAULT_CANVAS_BACKUP_APP_VERSION,
  atomicWriteStoreFile,
  currentStateFilePath,
  isMissing,
  storeNow,
  withCanvasBackupWriter,
  type CanvasBackupStoreOptions,
} from "./store"
import { isPlainObject, stableStringify, type BackupVersionGraph, type RuntimeImageVersion } from "./schema"
import {
  canonicalizeRuntimeVersions,
  buildVersionGraph,
  computeCanvasRevision,
  normalizeDocumentScopeCanvas,
  parseVersionGraph,
  rehydrateRuntimeVersions,
  type CanvasDocument,
} from "./version-graph"

export const CURRENT_CANVAS_STATE_FORMAT = "lhy-canvas-current-state" as const
export const CURRENT_CANVAS_STATE_SCHEMA_VERSION = 1 as const

export type StoredCurrentCanvasState = {
  format: typeof CURRENT_CANVAS_STATE_FORMAT
  schemaVersion: typeof CURRENT_CANVAS_STATE_SCHEMA_VERSION
  revision: string
  updatedAt: string
  canvas: CanvasDocument
  versions: RuntimeImageVersion[]
  graph: BackupVersionGraph
}

export type BrowserCanvasCandidate = {
  canvas: string | unknown
  versions?: readonly RuntimeImageVersion[]
  browserOwnedAssetBytes?: BrowserOwnedAssetByteMap
}

export type PublishCurrentCanvasInput = BrowserCanvasCandidate & {
  baseRevision: string | null
  acknowledgement?: "browser-new" | "browser-wins" | "restore"
}

export type UntouchedCanvasComparison =
  | {
      status: "empty"
      browserRevision: null
      serverRevision: null
      mutationsBlocked: false
      importAllowed: false
      choices: []
    }
  | {
      status: "browser-new"
      browserRevision: string
      serverRevision: null
      mutationsBlocked: true
      importAllowed: false
      choices: ["use-browser"]
    }
  | {
      status: "equal"
      browserRevision: string
      serverRevision: string
      mutationsBlocked: false
      importAllowed: true
      choices: []
    }
  | {
      status: "conflict"
      reason: "browser-empty" | "revision-mismatch"
      browserRevision: string | null
      serverRevision: string
      mutationsBlocked: true
      importAllowed: false
      choices: ["use-server"] | ["use-browser", "use-server"]
    }

type PreparedCurrentCanvas = {
  canvas: CanvasDocument
  versions: RuntimeImageVersion[]
  graph: BackupVersionGraph
  revision: string
  archive: BuiltCanvasBackup
}

export async function readCurrentCanvasState(
  options: CanvasBackupStoreOptions = {}
): Promise<StoredCurrentCanvasState | null> {
  let raw: string
  try {
    await inspectCanvasBackupArea("current", options)
    const path = currentStateFilePath(options)
    await assertSafeUserDataPath(path, options)
    raw = await readFile(path, "utf8")
  } catch (error) {
    if (isMissing(error)) return null
    throw new CanvasBackupStoreError(
      "current-state-read-failed",
      "无法读取本机画布安全副本",
      500
    )
  }

  try {
    return parseStoredCurrentCanvasState(JSON.parse(raw) as unknown)
  } catch (error) {
    if (error instanceof CanvasBackupStoreError) throw error
    throw new CanvasBackupStoreError(
      "current-state-corrupt",
      "本机画布安全副本已损坏",
      422
    )
  }
}

export async function compareUntouchedBrowserCanvas(
  browser: BrowserCanvasCandidate | null,
  options: CanvasBackupStoreOptions = {}
): Promise<UntouchedCanvasComparison> {
  const server = await readCurrentCanvasState(options)
  if (!browser && !server) {
    return {
      status: "empty",
      browserRevision: null,
      serverRevision: null,
      mutationsBlocked: false,
      importAllowed: false,
      choices: [],
    }
  }
  if (!browser && server) {
    return {
      status: "conflict",
      reason: "browser-empty",
      browserRevision: null,
      serverRevision: server.revision,
      mutationsBlocked: true,
      importAllowed: false,
      choices: ["use-server"],
    }
  }

  const prepared = await prepareCurrentCanvas(browser!, options)
  if (!server) {
    return {
      status: "browser-new",
      browserRevision: prepared.revision,
      serverRevision: null,
      mutationsBlocked: true,
      importAllowed: false,
      choices: ["use-browser"],
    }
  }
  if (prepared.revision === server.revision) {
    return {
      status: "equal",
      browserRevision: prepared.revision,
      serverRevision: server.revision,
      mutationsBlocked: false,
      importAllowed: true,
      choices: [],
    }
  }
  return {
    status: "conflict",
    reason: "revision-mismatch",
    browserRevision: prepared.revision,
    serverRevision: server.revision,
    mutationsBlocked: true,
    importAllowed: false,
    choices: ["use-browser", "use-server"],
  }
}

export function assertCanvasMutationAllowed(comparison: UntouchedCanvasComparison) {
  if (comparison.mutationsBlocked) {
    throw new CanvasBackupStoreError(
      "current-revision-conflict",
      "画布恢复冲突尚未解决，已暂停保存",
      409
    )
  }
}

export async function publishCurrentCanvas(
  input: PublishCurrentCanvasInput,
  options: CanvasBackupStoreOptions = {}
): Promise<StoredCurrentCanvasState> {
  return withCanvasBackupWriter(options, async () => {
    const current = await readCurrentCanvasState(options)
    if (!current) {
      if (input.baseRevision !== null) throwCurrentRevisionConflict()
      if (input.acknowledgement !== "browser-new") {
        throw new CanvasBackupStoreError(
          "browser-new-ack-required",
          "首次保存前必须确认使用浏览器画布",
          409
        )
      }
    } else if (input.baseRevision !== current.revision) {
      throwCurrentRevisionConflict()
    }

    const prepared = await prepareCurrentCanvas(input, options)
    if (current?.revision === prepared.revision) return current
    const materializedAssetPaths = await materializePreparedAssets(prepared.archive, options)
    const state: StoredCurrentCanvasState = {
      format: CURRENT_CANVAS_STATE_FORMAT,
      schemaVersion: CURRENT_CANVAS_STATE_SCHEMA_VERSION,
      revision: prepared.revision,
      updatedAt: storeNow(options).toISOString(),
      canvas: prepared.canvas,
      versions: prepared.versions,
      graph: prepared.graph,
    }

    try {
      await ensureCanvasBackupArea("current", options)
      await atomicWriteStoreFile(
        currentStateFilePath(options),
        stableStringify(state),
        options
      )
    } catch (error) {
      await Promise.all(materializedAssetPaths.map((path) => rm(path, { force: true })))
      if (error instanceof CanvasBackupStoreError) throw error
      throw new CanvasBackupStoreError(
        "current-state-write-failed",
        "无法保存本机画布安全副本",
        500
      )
    }
    return state
  })
}

export function parseStoredCurrentCanvasState(input: unknown): StoredCurrentCanvasState {
  if (
    !isPlainObject(input) ||
    input.format !== CURRENT_CANVAS_STATE_FORMAT ||
    input.schemaVersion !== CURRENT_CANVAS_STATE_SCHEMA_VERSION ||
    typeof input.revision !== "string" ||
    !/^[a-f0-9]{64}$/.test(input.revision) ||
    typeof input.updatedAt !== "string" ||
    !isCanonicalIsoDate(input.updatedAt) ||
    !Array.isArray(input.versions)
  ) {
    throw new CanvasBackupStoreError(
      "current-state-corrupt",
      "本机画布安全副本已损坏",
      422
    )
  }

  const allowedKeys = new Set([
    "format",
    "schemaVersion",
    "revision",
    "updatedAt",
    "canvas",
    "versions",
    "graph",
  ])
  if (Object.keys(input).some((key) => !allowedKeys.has(key))) {
    throw new CanvasBackupStoreError(
      "current-state-corrupt",
      "本机画布安全副本已损坏",
      422
    )
  }

  try {
    const canvas = normalizeDocumentScopeCanvas(input.canvas)
    const versions = canonicalizeRuntimeVersions(input.versions as RuntimeImageVersion[])
    const graph = parseVersionGraph(input.graph)
    if (
      stableStringify(canvas) !== stableStringify(input.canvas) ||
      stableStringify(versions) !== stableStringify(input.versions) ||
      stableStringify(graph) !== stableStringify(input.graph) ||
      stableStringify(rehydrateRuntimeVersions(canvas)) !== stableStringify(versions) ||
      stableStringify(buildVersionGraph(canvas, versions)) !== stableStringify(graph) ||
      computeCanvasRevision(canvas, graph) !== input.revision
    ) {
      throw new Error("current state is not canonical")
    }
    return {
      format: CURRENT_CANVAS_STATE_FORMAT,
      schemaVersion: CURRENT_CANVAS_STATE_SCHEMA_VERSION,
      revision: input.revision,
      updatedAt: input.updatedAt,
      canvas,
      versions,
      graph,
    }
  } catch {
    throw new CanvasBackupStoreError(
      "current-state-corrupt",
      "本机画布安全副本已损坏",
      422
    )
  }
}

async function prepareCurrentCanvas(
  input: BrowserCanvasCandidate,
  options: CanvasBackupStoreOptions
): Promise<PreparedCurrentCanvas> {
  const archive = await buildCanvasBackup({
    canvas: input.canvas,
    versions: input.versions,
    appVersion: options.appVersion ?? DEFAULT_CANVAS_BACKUP_APP_VERSION,
    createdAt: storeNow(options).toISOString(),
    reason: "automatic",
    browserOwnedAssetBytes: input.browserOwnedAssetBytes,
    resolveLocalAsset: (url) => resolveCandidateAsset(url, options),
  })
  return {
    canvas: archive.canvas,
    versions: rehydrateRuntimeVersions(archive.canvas),
    graph: archive.graph,
    revision: archive.manifest.revision,
    archive,
  }
}

async function resolveCandidateAsset(url: string, options: CanvasBackupStoreOptions) {
  try {
    const asset = await readCanvasAssetUrl(url, options)
    return { bytes: asset.bytes, mimeType: asset.mimeType }
  } catch (error) {
    if (
      error instanceof CanvasAssetError &&
      error.code === "asset-not-found" &&
      options.resolveLocalAsset
    ) {
      return options.resolveLocalAsset(url)
    }
    throw error
  }
}

async function materializePreparedAssets(
  archive: BuiltCanvasBackup,
  options: CanvasBackupStoreOptions
) {
  const inspected = inspectCanvasBackup(archive.bytes)
  const createdPaths: string[] = []
  try {
    for (const asset of archive.manifest.assets) {
      const bytes = inspected.assets.get(asset.path)
      if (!bytes) throw new Error("missing prepared asset")
      const expectedUrl = `/canvas-assets/${asset.path.slice("assets/".length)}`
      let existed = false
      try {
        const existing = await readCanvasAssetUrl(expectedUrl, options)
        existed = existing.source === "private"
      } catch (error) {
        if (!(error instanceof CanvasAssetError) || error.code !== "asset-not-found") throw error
      }
      const stored = await persistCanvasAsset(
        { bytes, kind: asset.kind, mimeType: asset.mime },
        options
      )
      if (stored.url !== expectedUrl || stored.sha256 !== asset.sha256) {
        throw new Error("materialized asset identity mismatch")
      }
      if (!existed) {
        const assetRoot = await inspectUserDataArea("asset", options)
        const storedPath = join(assetRoot, stored.fileName)
        await assertSafeUserDataPath(storedPath, options)
        createdPaths.push(storedPath)
      }
    }
  } catch {
    await Promise.all(createdPaths.map((path) => rm(path, { force: true })))
    throw new CanvasBackupStoreError(
      "asset-materialization-failed",
      "无法把画布素材写入安全存储",
      500
    )
  }
  return createdPaths
}

function throwCurrentRevisionConflict(): never {
  throw new CanvasBackupStoreError(
    "current-revision-conflict",
    "本机画布版本已变化，请先解决版本冲突",
    409
  )
}

function isCanonicalIsoDate(value: string) {
  const milliseconds = Date.parse(value)
  return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString() === value
}
