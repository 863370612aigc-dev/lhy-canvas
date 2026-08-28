import { createHash } from "node:crypto"
import { lstat, readFile, readdir, rm } from "node:fs/promises"
import { join } from "node:path"

import { CanvasAssetError, readCanvasAssetUrl } from "../canvas/asset-storage"
import { assertSafeUserDataPath } from "../canvas/user-data-root"
import { inspectCanvasBackupArea } from "./project-scope"
import { buildCanvasBackup, inspectCanvasBackup } from "./archive"
import { readCurrentCanvasState } from "./current-state"
import {
  assertBackupWriteCapacity,
  rotateVerifiedAutomaticBackups,
} from "./rotation"
import type { BackupReason } from "./schema"
import {
  CanvasBackupStoreError,
  DEFAULT_AUTOMATIC_BACKUP_INTERVAL_MS,
  DEFAULT_CANVAS_BACKUP_APP_VERSION,
  atomicWriteNewStoreFile,
  backupArchivePath,
  backupReasons,
  cleanupStoreTemporaryFiles,
  ensureBackupReasonDirectory,
  isMissing,
  storeNow,
  storeRandomUUID,
  validateBackupId,
  withCanvasBackupWriter,
  type CanvasBackupStoreOptions,
  type StoredCanvasBackupSummary,
} from "./store"
import { DEFAULT_BACKUP_LIMITS } from "./zip-metadata"

type ScheduledAutomaticBackup = {
  revision: string
  options: CanvasBackupStoreOptions
  timer: ReturnType<typeof setTimeout>
}

const scheduledAutomaticBackups = new Map<string, ScheduledAutomaticBackup>()
const automaticBackupScheduleGeneration = new Map<string, number>()

export type CreateStoredCanvasBackupInput = {
  readonly reason: BackupReason
  readonly expectedRevision?: string
}

export type CreateStoredCanvasBackupResult =
  | { readonly outcome: "created"; readonly backup: StoredCanvasBackupSummary }
  | { readonly outcome: "deduplicated"; readonly backup: StoredCanvasBackupSummary }
  | {
      readonly outcome: "coalesced"
      readonly backup: StoredCanvasBackupSummary
      readonly pendingRevision: string
      readonly nextEligibleAt: string
    }

export async function createStoredCanvasBackup(
  input: CreateStoredCanvasBackupInput,
  options: CanvasBackupStoreOptions = {}
): Promise<CreateStoredCanvasBackupResult> {
  return withCanvasBackupWriter(options, async () => {
    await cleanupStoreTemporaryFiles(options)
    const current = await readCurrentCanvasState(options)
    if (!current) {
      throw new CanvasBackupStoreError("no-current-canvas", "当前没有可备份的画布", 409)
    }
    if (input.expectedRevision && input.expectedRevision !== current.revision) {
      throw new CanvasBackupStoreError(
        "current-revision-conflict",
        "本机画布版本已变化，备份未创建",
        409
      )
    }

    const history = await listStoredCanvasBackups({ verify: true }, options)
    if (input.reason === "automatic") {
      const verifiedAutomatic = history.filter(
        (entry) => entry.reason === "automatic" && entry.integrity === "verified"
      )
      const identical = verifiedAutomatic.find((entry) => entry.revision === current.revision)
      if (identical) return { outcome: "deduplicated", backup: identical }
      const latest = verifiedAutomatic[0]
      const interval = options.automaticIntervalMs ?? DEFAULT_AUTOMATIC_BACKUP_INTERVAL_MS
      const now = storeNow(options)
      if (latest && now.getTime() - Date.parse(latest.createdAt) < interval) {
        scheduleCoalescedAutomaticBackup(current.revision, options)
        return {
          outcome: "coalesced",
          backup: latest,
          pendingRevision: current.revision,
          nextEligibleAt: new Date(Date.parse(latest.createdAt) + interval).toISOString(),
        }
      }
    }

    const createdAt = storeNow(options).toISOString()
    const built = await buildCanvasBackup({
      canvas: current.canvas,
      versions: current.versions,
      appVersion: options.appVersion ?? DEFAULT_CANVAS_BACKUP_APP_VERSION,
      createdAt,
      reason: input.reason,
      resolveLocalAsset: (url) => resolveStoredAsset(url, options),
    })
    if (built.manifest.revision !== current.revision) {
      throw new CanvasBackupStoreError(
        "current-state-corrupt",
        "当前画布版本无法通过完整性校验",
        422
      )
    }
    const inMemory = inspectCanvasBackup(built.bytes)
    if (inMemory.revision !== current.revision) {
      throw new CanvasBackupStoreError(
        "backup-integrity-failed",
        "备份完整性校验失败",
        422
      )
    }

    const backupId = createBackupId(createdAt, current.revision, options)
    if (history.some((entry) => entry.id === backupId)) {
      throw new CanvasBackupStoreError(
        "backup-write-failed",
        "备份标识冲突，未覆盖已有备份",
        500
      )
    }
    const summary = verifiedSummary(
      backupId,
      input.reason,
      Buffer.from(built.bytes),
      inMemory
    )
    await ensureBackupReasonDirectory(input.reason, options)
    const capacity = await assertBackupWriteCapacity(
      {
        reason: input.reason,
        incomingBytes: built.bytes.length,
        history,
        incomingSummary: summary,
      },
      options
    )
    const finalPath = backupArchivePath(input.reason, backupId, options)
    try {
      await atomicWriteNewStoreFile(finalPath, built.bytes, options)
    } catch (error) {
      if (error instanceof CanvasBackupStoreError) throw error
      throw new CanvasBackupStoreError("backup-write-failed", "无法写入备份文件", 500)
    }

    try {
      const persisted = await readVerifiedArchive(finalPath, backupId, input.reason)
      if (persisted.summary.sha256 !== summary.sha256) {
        throw new CanvasBackupStoreError(
          "backup-integrity-failed",
          "备份写入后的完整性校验失败",
          422
        )
      }
      await rotateVerifiedAutomaticBackups(capacity.victims, options)
      return { outcome: "created", backup: persisted.summary }
    } catch (error) {
      await rm(finalPath, { force: true }).catch(() => undefined)
      if (error instanceof CanvasBackupStoreError) throw error
      throw new CanvasBackupStoreError(
        "backup-integrity-failed",
        "备份写入后的完整性校验失败",
        422
      )
    }
  })
}

export function scheduleCoalescedAutomaticBackup(
  revision: string,
  options: CanvasBackupStoreOptions = {}
) {
  const key = normalizeScheduleKey(options.dataRoot ?? "default")
  const generation = (automaticBackupScheduleGeneration.get(key) ?? 0) + 1
  automaticBackupScheduleGeneration.set(key, generation)
  const existing = scheduledAutomaticBackups.get(key)
  if (existing) clearTimeout(existing.timer)
  scheduledAutomaticBackups.delete(key)
  const interval = options.automaticIntervalMs ?? DEFAULT_AUTOMATIC_BACKUP_INTERVAL_MS
  void nextAutomaticBackupDelay(options, interval).then((delay) => {
    if (automaticBackupScheduleGeneration.get(key) !== generation) return
    const scheduled: ScheduledAutomaticBackup = {
      revision,
      options,
      timer: setTimeout(() => {
        if (scheduledAutomaticBackups.get(key) !== scheduled) return
        scheduledAutomaticBackups.delete(key)
        void createStoredCanvasBackup(
          { reason: "automatic", expectedRevision: scheduled.revision },
          scheduled.options
        ).catch(() => undefined)
      }, delay),
    }
    scheduled.timer.unref?.()
    scheduledAutomaticBackups.set(key, scheduled)
  }).catch(() => undefined)
}

export function cancelScheduledAutomaticBackup(
  options?: CanvasBackupStoreOptions
) {
  if (!options) {
    for (const scheduled of scheduledAutomaticBackups.values()) clearTimeout(scheduled.timer)
    scheduledAutomaticBackups.clear()
    automaticBackupScheduleGeneration.clear()
    return
  }
  const key = normalizeScheduleKey(options.dataRoot ?? "default")
  automaticBackupScheduleGeneration.set(
    key,
    (automaticBackupScheduleGeneration.get(key) ?? 0) + 1
  )
  const scheduled = scheduledAutomaticBackups.get(key)
  if (scheduled) clearTimeout(scheduled.timer)
  scheduledAutomaticBackups.delete(key)
}

export async function listStoredCanvasBackups(
  input: { readonly verify?: boolean } = {},
  options: CanvasBackupStoreOptions = {}
): Promise<StoredCanvasBackupSummary[]> {
  let backupRoot: string
  try {
    backupRoot = await inspectCanvasBackupArea("backup", options)
  } catch (error) {
    if (isMissing(error)) return []
    throw new CanvasBackupStoreError(
      "backup-store-read-failed",
      "无法读取备份历史",
      500
    )
  }
  const summaries: StoredCanvasBackupSummary[] = []

  for (const reason of backupReasons()) {
    const directory = join(backupRoot, reason)
    await assertSafeUserDataPath(directory, options)
    let names: string[]
    try {
      names = await readdir(directory)
    } catch (error) {
      if (isMissing(error)) continue
      throw new CanvasBackupStoreError(
        "backup-store-read-failed",
        "无法读取备份历史",
        500
      )
    }
    for (const name of names) {
      const match = name.match(/^([a-z0-9][a-z0-9_-]{0,127})\.zip$/)
      if (!match) continue
      const id = match[1]
      const path = join(directory, name)
      await assertSafeUserDataPath(path, options)
      let entry
      try {
        entry = await lstat(path)
      } catch (error) {
        if (isMissing(error)) continue
        throw new CanvasBackupStoreError(
          "backup-store-read-failed",
          "无法读取备份历史",
          500
        )
      }
      if (!entry.isFile() || entry.isSymbolicLink()) continue
      if (input.verify === false) {
        summaries.push({
          id,
          reason,
          createdAt: entry.mtime.toISOString(),
          revision: null,
          bytes: entry.size,
          sha256: null,
          integrity: "unchecked",
          fileName: safeDownloadFileName(reason, entry.mtime.toISOString(), id),
        })
        continue
      }
      try {
        const verified = await readVerifiedArchive(path, id, reason)
        summaries.push(verified.summary)
      } catch {
        summaries.push({
          id,
          reason,
          createdAt: entry.mtime.toISOString(),
          revision: null,
          bytes: entry.size,
          sha256: null,
          integrity: "corrupt",
          fileName: safeDownloadFileName(reason, entry.mtime.toISOString(), id),
          errorCode: "backup-integrity-failed",
        })
      }
    }
  }
  return summaries.sort(compareBackupSummaries)
}

export async function getStoredCanvasBackup(
  backupId: string,
  options: CanvasBackupStoreOptions = {}
) {
  validateBackupId(backupId)
  for (const reason of backupReasons()) {
    const path = backupArchivePath(reason, backupId, options)
    await assertSafeUserDataPath(path, options)
    try {
      const entry = await lstat(path)
      if (!entry.isFile() || entry.isSymbolicLink()) continue
      return await readVerifiedArchive(path, backupId, reason)
    } catch (error) {
      if (isMissing(error)) continue
      if (error instanceof CanvasBackupStoreError) throw error
      throw new CanvasBackupStoreError(
        "backup-integrity-failed",
        "备份完整性校验失败",
        422
      )
    }
  }
  throw new CanvasBackupStoreError("backup-not-found", "备份不存在", 404)
}

async function readVerifiedArchive(
  path: string,
  backupId: string,
  reason: BackupReason
) {
  let bytes: Buffer
  try {
    const entry = await lstat(path)
    if (
      !entry.isFile() ||
      entry.isSymbolicLink() ||
      entry.size > DEFAULT_BACKUP_LIMITS.maxArchiveBytes
    ) {
      throw new Error("invalid archive entry")
    }
    bytes = await readFile(path)
  } catch (error) {
    if (isMissing(error)) {
      throw new CanvasBackupStoreError("backup-not-found", "备份不存在", 404)
    }
    throw new CanvasBackupStoreError(
      "backup-integrity-failed",
      "备份完整性校验失败",
      422
    )
  }
  try {
    const inspected = inspectCanvasBackup(bytes)
    if (inspected.manifest.reason !== reason) {
      throw new CanvasBackupStoreError(
        "backup-reason-mismatch",
        "备份类型与存储位置不一致",
        422
      )
    }
    return {
      summary: verifiedSummary(backupId, reason, bytes, inspected),
      bytes,
    }
  } catch (error) {
    if (error instanceof CanvasBackupStoreError) throw error
    throw new CanvasBackupStoreError(
      "backup-integrity-failed",
      "备份完整性校验失败",
      422
    )
  }
}

async function resolveStoredAsset(url: string, options: CanvasBackupStoreOptions) {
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

function verifiedSummary(
  id: string,
  reason: BackupReason,
  bytes: Uint8Array,
  inspected: ReturnType<typeof inspectCanvasBackup>
): StoredCanvasBackupSummary {
  const createdAt = inspected.manifest.createdAt
  return {
    id,
    reason,
    createdAt,
    revision: inspected.revision,
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    integrity: "verified",
    appVersion: inspected.manifest.appVersion,
    imageCount: inspected.manifest.assets.filter((asset) => asset.kind === "image").length,
    videoCount: inspected.manifest.assets.filter((asset) => asset.kind === "video").length,
    fileName: safeDownloadFileName(reason, createdAt, id),
  }
}

function createBackupId(
  createdAt: string,
  revision: string,
  options: CanvasBackupStoreOptions
) {
  const timestamp = createdAt.replace(/[^0-9]/g, "").slice(0, 17)
  const suffix = storeRandomUUID(options).replace(/[^a-zA-Z0-9]/g, "").toLocaleLowerCase("en-US")
  return validateBackupId(`${timestamp}_${revision.slice(0, 16)}_${suffix.slice(0, 16)}`)
}

function safeDownloadFileName(reason: BackupReason, createdAt: string, id: string) {
  const timestamp = createdAt.replace(/[^0-9]/g, "").slice(0, 14)
  return `LHY-Canvas-${reason}-${timestamp}-${id.slice(-12)}.zip`
}

function compareBackupSummaries(
  left: StoredCanvasBackupSummary,
  right: StoredCanvasBackupSummary
) {
  const byCreatedAt = right.createdAt.localeCompare(left.createdAt)
  return byCreatedAt || right.id.localeCompare(left.id)
}

function normalizeScheduleKey(value: string) {
  return process.platform === "win32" ? value.toLocaleLowerCase("en-US") : value
}

async function nextAutomaticBackupDelay(
  options: CanvasBackupStoreOptions,
  interval: number
) {
  const latest = (await listStoredCanvasBackups({ verify: true }, options)).find(
    (entry) => entry.reason === "automatic" && entry.integrity === "verified"
  )
  if (!latest) return 0
  return Math.max(0, Date.parse(latest.createdAt) + interval - storeNow(options).getTime())
}
