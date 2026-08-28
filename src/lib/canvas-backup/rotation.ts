import { createHash } from "node:crypto"
import { lstat, readFile, readdir, rm, statfs } from "node:fs/promises"
import { join } from "node:path"

import { assertSafeUserDataPath } from "../canvas/user-data-root"
import { inspectCanvasBackupArea } from "./project-scope"
import { inspectCanvasBackup } from "./archive"
import type { BackupReason } from "./schema"
import {
  CanvasBackupStoreError,
  DEFAULT_AUTOMATIC_BACKUP_RETENTION,
  DEFAULT_BACKUP_STORE_CAPACITY_BYTES,
  backupArchivePath,
  backupReasons,
  isMissing,
  type CanvasBackupStoreOptions,
  type StoredCanvasBackupSummary,
} from "./store"
import { DEFAULT_BACKUP_LIMITS } from "./zip-metadata"

export type BackupStoreUsage = {
  readonly bytes: number
  readonly files: number
  readonly byReason: Readonly<Record<BackupReason, { bytes: number; files: number }>>
}

export async function getBackupStoreUsage(
  options: CanvasBackupStoreOptions = {}
): Promise<BackupStoreUsage> {
  const byReason: Record<BackupReason, { bytes: number; files: number }> = {
    manual: { bytes: 0, files: 0 },
    automatic: { bytes: 0, files: 0 },
    "pre-restore": { bytes: 0, files: 0 },
  }
  let backupRoot: string
  try {
    backupRoot = await inspectCanvasBackupArea("backup", options)
  } catch (error) {
    if (isMissing(error)) return { bytes: 0, files: 0, byReason }
    throw error
  }

  for (const reason of backupReasons()) {
    const directory = join(backupRoot, reason)
    await assertSafeUserDataPath(directory, options)
    let names: string[]
    try {
      names = await readdir(directory)
    } catch (error) {
      if (isMissing(error)) continue
      if (error instanceof CanvasBackupStoreError) throw error
      throw new CanvasBackupStoreError(
        "backup-store-read-failed",
        "无法统计备份存储空间",
        500
      )
    }
    for (const name of names) {
      if (!/^[a-z0-9][a-z0-9_-]{0,127}\.zip$/.test(name)) continue
      const path = join(directory, name)
      await assertSafeUserDataPath(path, options)
      let entry
      try {
        entry = await lstat(path)
      } catch (error) {
        if (isMissing(error)) continue
        throw new CanvasBackupStoreError(
          "backup-store-read-failed",
          "无法统计备份存储空间",
          500
        )
      }
      if (!entry.isFile() || entry.isSymbolicLink()) continue
      byReason[reason].bytes += entry.size
      byReason[reason].files += 1
    }
  }

  return {
    bytes: backupReasons().reduce((sum, reason) => sum + byReason[reason].bytes, 0),
    files: backupReasons().reduce((sum, reason) => sum + byReason[reason].files, 0),
    byReason,
  }
}

export function selectAutomaticRotationVictims(
  history: readonly StoredCanvasBackupSummary[],
  incoming?: Pick<StoredCanvasBackupSummary, "createdAt" | "id" | "reason" | "integrity">,
  retention = DEFAULT_AUTOMATIC_BACKUP_RETENTION
) {
  if (!Number.isSafeInteger(retention) || retention < 1) {
    throw new CanvasBackupStoreError(
      "backup-capacity-exceeded",
      "自动备份保留数量配置无效",
      507
    )
  }
  const verified = history.filter(
    (entry) => entry.reason === "automatic" && entry.integrity === "verified"
  )
  const candidates = incoming?.reason === "automatic" && incoming.integrity === "verified"
    ? [incoming, ...verified]
    : verified
  const sorted = candidates.sort(compareNewestFirst)
  const retainedIds = new Set(sorted.slice(0, retention).map((entry) => entry.id))
  return verified.filter((entry) => !retainedIds.has(entry.id))
}

export async function assertBackupWriteCapacity(
  input: {
    reason: BackupReason
    incomingBytes: number
    history: readonly StoredCanvasBackupSummary[]
    incomingSummary?: Pick<
      StoredCanvasBackupSummary,
      "createdAt" | "id" | "reason" | "integrity"
    >
  },
  options: CanvasBackupStoreOptions = {}
) {
  if (!Number.isSafeInteger(input.incomingBytes) || input.incomingBytes < 0) {
    throw new CanvasBackupStoreError(
      "backup-capacity-exceeded",
      "备份大小超过存储限制",
      507
    )
  }
  const capacity = options.maxStoreBytes ?? DEFAULT_BACKUP_STORE_CAPACITY_BYTES
  if (!Number.isSafeInteger(capacity) || capacity < 0) {
    throw new CanvasBackupStoreError(
      "backup-capacity-exceeded",
      "备份存储容量配置无效",
      507
    )
  }
  const usage = await getBackupStoreUsage(options)
  const victims = input.reason === "automatic"
    ? selectAutomaticRotationVictims(
        input.history,
        input.incomingSummary,
        options.automaticRetention
      )
    : []
  const reclaimableBytes = victims.reduce((sum, entry) => sum + entry.bytes, 0)
  if (usage.bytes + input.incomingBytes - reclaimableBytes > capacity) {
    throw new CanvasBackupStoreError(
      "backup-capacity-exceeded",
      input.reason === "automatic"
        ? "自动备份空间不足，未删除手动或恢复前备份"
        : "备份空间不足，未删除已有手动或恢复前备份",
      507
    )
  }

  let available: number
  try {
    const root = await inspectCanvasBackupArea("backup", options)
    available = options.getFreeBytes
      ? await options.getFreeBytes(root)
      : await availableBytes(root)
  } catch (error) {
    if (error instanceof CanvasBackupStoreError) throw error
    throw new CanvasBackupStoreError(
      "backup-free-space-insufficient",
      "无法确认备份磁盘可用空间",
      507
    )
  }
  if (!Number.isFinite(available) || available < input.incomingBytes) {
    throw new CanvasBackupStoreError(
      "backup-free-space-insufficient",
      "磁盘可用空间不足，备份未写入",
      507
    )
  }
  return { usage, victims }
}

export async function rotateVerifiedAutomaticBackups(
  victims: readonly StoredCanvasBackupSummary[],
  options: CanvasBackupStoreOptions = {}
) {
  const active = await (options.activePreRestoreBackupIds?.() ?? Promise.resolve(new Set<string>()))
  let removed = 0
  for (const victim of victims) {
    if (
      victim.reason !== "automatic" ||
      victim.integrity !== "verified" ||
      active.has(victim.id)
    ) {
      continue
    }
    const path = backupArchivePath("automatic", victim.id, options)
    await assertSafeUserDataPath(path, options)
    try {
      const entry = await lstat(path)
      if (!entry.isFile() || entry.isSymbolicLink()) continue
      if (entry.size !== victim.bytes || entry.size > DEFAULT_BACKUP_LIMITS.maxArchiveBytes) {
        throwBackupIntegrityFailure()
      }
      const bytes = await readFile(path)
      let inspected
      try {
        inspected = inspectCanvasBackup(bytes)
      } catch {
        throwBackupIntegrityFailure()
      }
      const sha256 = createHash("sha256").update(bytes).digest("hex")
      if (
        victim.sha256 === null ||
        sha256 !== victim.sha256 ||
        inspected.revision !== victim.revision ||
        inspected.manifest.reason !== "automatic"
      ) {
        throwBackupIntegrityFailure()
      }
      await rm(path)
      removed += 1
    } catch (error) {
      if (isMissing(error)) continue
      if (error instanceof CanvasBackupStoreError) throw error
      throw new CanvasBackupStoreError(
        "backup-write-failed",
        "自动备份轮换失败",
        500
      )
    }
  }
  return { removed }
}

function throwBackupIntegrityFailure(): never {
  throw new CanvasBackupStoreError(
    "backup-integrity-failed",
    "自动备份在轮换前未通过完整性校验",
    422
  )
}

function compareNewestFirst(
  left: Pick<StoredCanvasBackupSummary, "createdAt" | "id">,
  right: Pick<StoredCanvasBackupSummary, "createdAt" | "id">
) {
  const byDate = right.createdAt.localeCompare(left.createdAt)
  return byDate || right.id.localeCompare(left.id)
}

async function availableBytes(directory: string) {
  const stats = await statfs(directory)
  return Number(stats.bavail) * Number(stats.bsize)
}
