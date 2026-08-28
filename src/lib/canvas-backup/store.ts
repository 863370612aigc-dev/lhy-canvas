import { randomUUID } from "node:crypto"
import { constants as fsConstants } from "node:fs"
import { link, lstat, mkdir, open, readdir, rename, rm } from "node:fs/promises"
import { basename, join } from "node:path"

import type { CanvasAssetStorageOptions } from "../canvas/asset-storage"
import { assertSafeUserDataPath, fsyncDirectory, resolveUserDataRoot } from "../canvas/user-data-root"
import {
  canvasBackupAreaPath,
  ensureCanvasBackupArea,
  inspectCanvasBackupArea,
  type CanvasProjectScopeOptions,
} from "./project-scope"
import type { ResolvedLocalAsset } from "./archive"
import type { BackupReason } from "./schema"

export const DEFAULT_CANVAS_BACKUP_APP_VERSION = "2.1.3"
export const DEFAULT_BACKUP_STORE_CAPACITY_BYTES = 5 * 1024 * 1024 * 1024
export const DEFAULT_AUTOMATIC_BACKUP_INTERVAL_MS = 10 * 60 * 1_000
export const DEFAULT_AUTOMATIC_BACKUP_RETENTION = 5

export type CanvasBackupStoreOptions = CanvasAssetStorageOptions & CanvasProjectScopeOptions & {
  readonly appVersion?: string
  readonly now?: () => Date
  readonly randomUUID?: () => string
  readonly maxStoreBytes?: number
  readonly automaticIntervalMs?: number
  readonly automaticRetention?: number
  readonly getFreeBytes?: (directory: string) => Promise<number>
  readonly activePreRestoreBackupIds?: () => Promise<ReadonlySet<string>>
  readonly beforeCurrentStatePublish?: () => Promise<void> | void
  readonly beforeBackupArchivePublish?: () => Promise<void> | void
  readonly resolveLocalAsset?: (
    url: string
  ) => Promise<ResolvedLocalAsset> | ResolvedLocalAsset
}

export type StoredCanvasBackupIntegrity = "verified" | "corrupt" | "unchecked"

export type StoredCanvasBackupSummary = {
  readonly id: string
  readonly reason: BackupReason
  readonly createdAt: string
  readonly revision: string | null
  readonly bytes: number
  readonly sha256: string | null
  readonly integrity: StoredCanvasBackupIntegrity
  readonly appVersion?: string
  readonly imageCount?: number
  readonly videoCount?: number
  readonly fileName: string
  readonly errorCode?: "backup-integrity-failed"
}

export type CanvasBackupStoreErrorCode =
  | "asset-materialization-failed"
  | "backup-capacity-exceeded"
  | "backup-free-space-insufficient"
  | "backup-integrity-failed"
  | "backup-not-found"
  | "backup-read-failed"
  | "backup-reason-mismatch"
  | "backup-store-read-failed"
  | "backup-write-failed"
  | "browser-new-ack-required"
  | "current-revision-conflict"
  | "current-state-corrupt"
  | "current-state-read-failed"
  | "current-state-write-failed"
  | "invalid-backup-id"
  | "no-current-canvas"

export class CanvasBackupStoreError extends Error {
  constructor(
    readonly code: CanvasBackupStoreErrorCode,
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = "CanvasBackupStoreError"
    Object.setPrototypeOf(this, new.target.prototype)
  }
}

const BACKUP_REASONS: readonly BackupReason[] = ["manual", "automatic", "pre-restore"]
const BACKUP_ID = /^[a-z0-9][a-z0-9_-]{0,127}$/
const OWNED_TEMP = /^\.lhy-backup-[a-zA-Z0-9._-]+\.tmp$/
const writerQueues = new Map<string, Promise<void>>()

export function storeNow(options: CanvasBackupStoreOptions = {}) {
  return (options.now ?? (() => new Date()))()
}

export function storeRandomUUID(options: CanvasBackupStoreOptions = {}) {
  return (options.randomUUID ?? randomUUID)()
}

export function validateBackupId(backupId: string) {
  if (!BACKUP_ID.test(backupId)) {
    throw new CanvasBackupStoreError("invalid-backup-id", "备份标识无效", 400)
  }
  return backupId
}

export function currentStateFilePath(options: CanvasBackupStoreOptions = {}) {
  return join(canvasBackupAreaPath("current", options), "state.json")
}

export function backupArchivePath(
  reason: BackupReason,
  backupId: string,
  options: CanvasBackupStoreOptions = {}
) {
  return join(canvasBackupAreaPath("backup", options), reason, `${validateBackupId(backupId)}.zip`)
}

export async function ensureBackupReasonDirectory(
  reason: BackupReason,
  options: CanvasBackupStoreOptions = {}
) {
  assertBackupReason(reason)
  const backupRoot = await ensureCanvasBackupArea("backup", options)
  const directory = join(backupRoot, reason)
  await assertSafeUserDataPath(directory, options)
  await mkdir(directory, { recursive: true })
  await assertSafeUserDataPath(directory, options)
  return directory
}

export async function withCanvasBackupWriter<T>(
  options: CanvasBackupStoreOptions,
  task: () => Promise<T>
): Promise<T> {
  const key = normalizeQueueKey(resolveUserDataRoot(options))
  const prior = writerQueues.get(key) ?? Promise.resolve()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const tail = prior.catch(() => undefined).then(() => gate)
  writerQueues.set(key, tail)
  await prior.catch(() => undefined)
  try {
    return await task()
  } finally {
    release()
    if (writerQueues.get(key) === tail) writerQueues.delete(key)
  }
}

export async function atomicWriteStoreFile(
  targetPath: string,
  bytes: Uint8Array | Buffer | string,
  options: CanvasBackupStoreOptions = {}
) {
  const directory = join(targetPath, "..")
  await assertSafeUserDataPath(directory, options)
  await assertSafeUserDataPath(targetPath, options)
  const temporaryPath = join(
    directory,
    `.lhy-backup-${basename(targetPath)}.${storeRandomUUID(options)}.tmp`
  )
  await assertSafeUserDataPath(temporaryPath, options)
  const handle = await open(
    temporaryPath,
    fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
    0o600
  )
  try {
    await handle.writeFile(bytes)
    await handle.sync()
  } finally {
    await handle.close()
  }

  try {
    await options.beforeCurrentStatePublish?.()
    await rename(temporaryPath, targetPath)
    await fsyncDirectory(directory)
  } finally {
    await rm(temporaryPath, { force: true })
  }
}

export async function atomicWriteNewStoreFile(
  targetPath: string,
  bytes: Uint8Array | Buffer | string,
  options: CanvasBackupStoreOptions = {}
) {
  const directory = join(targetPath, "..")
  await assertSafeUserDataPath(directory, options)
  await assertSafeUserDataPath(targetPath, options)
  const temporaryPath = join(
    directory,
    `.lhy-backup-${basename(targetPath)}.${storeRandomUUID(options)}.tmp`
  )
  await assertSafeUserDataPath(temporaryPath, options)
  const handle = await open(
    temporaryPath,
    fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
    0o600
  )
  try {
    await handle.writeFile(bytes)
    await handle.sync()
  } finally {
    await handle.close()
  }

  try {
    await options.beforeBackupArchivePublish?.()
    await link(temporaryPath, targetPath)
    await fsyncDirectory(directory)
  } finally {
    await rm(temporaryPath, { force: true })
  }
}

export async function cleanupStoreTemporaryFiles(
  options: CanvasBackupStoreOptions = {}
) {
  const directories: string[] = []
  try {
    directories.push(await inspectCanvasBackupArea("current", options))
  } catch (error) {
    if (!isMissing(error)) throw error
  }
  try {
    const backupRoot = await inspectCanvasBackupArea("backup", options)
    directories.push(...BACKUP_REASONS.map((reason) => join(backupRoot, reason)))
  } catch (error) {
    if (!isMissing(error)) throw error
  }

  let removed = 0
  for (const directory of directories) {
    await assertSafeUserDataPath(directory, options)
    let names: string[]
    try {
      names = await readdir(directory)
    } catch (error) {
      if (isMissing(error)) continue
      throw new CanvasBackupStoreError(
        "backup-store-read-failed",
        "无法清理备份临时文件",
        500
      )
    }
    for (const name of names) {
      if (!OWNED_TEMP.test(name)) continue
      const path = join(directory, name)
      await assertSafeUserDataPath(path, options)
      let entry
      try {
        entry = await lstat(path)
      } catch (error) {
        if (isMissing(error)) continue
        throw new CanvasBackupStoreError(
          "backup-store-read-failed",
          "无法清理备份临时文件",
          500
        )
      }
      if (!entry.isFile() || entry.isSymbolicLink()) continue
      await rm(path, { force: true })
      removed += 1
    }
  }
  return { removed }
}

export function backupReasons(): readonly BackupReason[] {
  return BACKUP_REASONS
}

function assertBackupReason(value: string): asserts value is BackupReason {
  if (!BACKUP_REASONS.includes(value as BackupReason)) {
    throw new CanvasBackupStoreError("backup-write-failed", "备份类型无效", 400)
  }
}

function normalizeQueueKey(path: string) {
  return process.platform === "win32" ? path.toLocaleLowerCase("en-US") : path
}

export function isMissing(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error && error.code === "ENOENT"
}
