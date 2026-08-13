import { BackupContractError } from "./schema"
import { getStoredCanvasBackup } from "./create"
import { readCurrentCanvasState } from "./current-state"
import { readRestoreJournal } from "./journal"
import { inspectCanvasBackup, type InspectedCanvasBackup } from "./archive"
import { archiveDigest, readRestoreStaging } from "./restore-staging"
import { releaseRestoreLock } from "./restore-lock"
import { CanvasBackupStoreError } from "./store"
import {
  RestoreServiceError,
  type RestoreJournal,
  type RestoreServiceOptions,
} from "./restore-contract"
import type { CanvasRestorePayload } from "./restore-types"

type BrowserBasePreservation = {
  readonly browserBaseRevision: string
  readonly browserSafetyBackupId?: string
  readonly serverBaseRevision: string
}

export function inspectForRestore(
  archive: Uint8Array,
  options: RestoreServiceOptions
) {
  try {
    return inspectCanvasBackup(archive, options.restoreLimits)
  } catch (error) {
    if (error instanceof BackupContractError && error.status === 413) throw error
    throw new RestoreServiceError(
      "restore-archive-invalid",
      "备份文件未通过完整性校验",
      422
    )
  }
}

export async function inspectJournalStaging(
  journal: RestoreJournal,
  options: RestoreServiceOptions
) {
  const { archive } = await readRestoreStaging(journal.stagingId, options)
  if (archiveDigest(archive) !== journal.archiveSha256) invalidToken()
  const inspected = inspectForRestore(archive, options)
  if (inspected.revision !== journal.targetRevision) invalidToken()
  return inspected
}

export async function readPendingAndCleanupLock(options: RestoreServiceOptions) {
  const journal = await readRestoreJournal(options)
  if (!journal) return null
  if (journal.phase !== "verified") return journal
  await releaseRestoreLock(journal.id, options)
  return null
}

export async function requireCurrent(options: RestoreServiceOptions) {
  const current = await readCurrentCanvasState(options)
  if (!current) revisionConflict()
  return current
}

export function restorePayload(
  journal: RestoreJournal,
  inspected: InspectedCanvasBackup,
  revision: string
): CanvasRestorePayload {
  return { journal, revision, canvas: inspected.canvas, graph: inspected.graph }
}

export async function inspectPreRestoreBackup(
  journal: RestoreJournal,
  options: RestoreServiceOptions
) {
  const preRestore = await getStoredCanvasBackup(journal.preRestoreBackupId, options)
  if (
    preRestore.summary.reason !== "pre-restore" ||
    preRestore.summary.revision !== journal.preRestoreRevision
  ) {
    throw new RestoreServiceError(
      "pre-restore-backup-required",
      "恢复前安全备份不可用",
      409
    )
  }
  return inspectForRestore(preRestore.bytes, options)
}

export async function requireBrowserBasePreserved(
  input: BrowserBasePreservation,
  options: RestoreServiceOptions
) {
  if (input.browserBaseRevision === input.serverBaseRevision) return
  if (!input.browserSafetyBackupId) browserBaseNotPreserved()
  let safety
  try {
    safety = await getStoredCanvasBackup(input.browserSafetyBackupId, options)
  } catch (error) {
    if (error instanceof CanvasBackupStoreError) browserBaseNotPreserved()
    throw error
  }
  if (
    safety.summary.integrity !== "verified" ||
    !["manual", "pre-restore"].includes(safety.summary.reason) ||
    safety.summary.revision !== input.browserBaseRevision
  ) browserBaseNotPreserved()
}

export function storeNowMs(options: RestoreServiceOptions) {
  return (options.now ?? (() => new Date()))().getTime()
}

export function invalidToken(): never {
  throw new RestoreServiceError("restore-token-invalid", "恢复令牌无效", 409)
}

export function revisionConflict(): never {
  throw new RestoreServiceError("current-revision-conflict", "本机画布版本已变化", 409)
}

export function restoreLocked(): never {
  throw new RestoreServiceError("restore-locked", "已有恢复操作尚未完成", 423)
}

export function verificationMismatch(): never {
  throw new RestoreServiceError(
    "restore-verification-mismatch",
    "浏览器画布版本与待验证版本不一致",
    409
  )
}

function browserBaseNotPreserved(): never {
  throw new RestoreServiceError(
    "browser-base-not-preserved",
    "浏览器画布与本机版本不同，必须先创建并验证安全备份",
    409
  )
}
