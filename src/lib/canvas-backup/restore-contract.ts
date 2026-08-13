import type { CanvasBackupStoreOptions } from "./store"
import type { BackupLimits } from "./zip-metadata"

export const RESTORE_JOURNAL_FORMAT = "lhy-canvas-restore-journal" as const
export const RESTORE_JOURNAL_SCHEMA_VERSION = 1 as const
export const RESTORE_STAGING_FORMAT = "lhy-canvas-restore-staging" as const
export const RESTORE_STAGING_SCHEMA_VERSION = 1 as const
export const DEFAULT_RESTORE_TOKEN_TTL_MS = 15 * 60 * 1_000

export type RestoreJournalPhase =
  | "staged"
  | "server-committed"
  | "browser-imported"
  | "verified"

export type RestoreJournalMode = "restore" | "rollback"

export type RestoreJournal = {
  readonly format: typeof RESTORE_JOURNAL_FORMAT
  readonly schemaVersion: typeof RESTORE_JOURNAL_SCHEMA_VERSION
  readonly id: string
  readonly phase: RestoreJournalPhase
  readonly mode: RestoreJournalMode
  readonly stagingId: string
  readonly archiveSha256: string
  readonly targetRevision: string
  readonly preRestoreRevision: string
  readonly preRestoreBackupId: string
  readonly serverBaseRevision: string
  readonly browserBaseRevision: string
  readonly expectedBrowserRevision: string
  readonly createdAt: string
  readonly updatedAt: string
}

export type RestoreStagingRecord = {
  readonly format: typeof RESTORE_STAGING_FORMAT
  readonly schemaVersion: typeof RESTORE_STAGING_SCHEMA_VERSION
  readonly stagingId: string
  readonly tokenHash: string
  readonly archiveSha256: string
  readonly targetRevision: string
  readonly serverBaseRevision: string
  readonly browserBaseRevision: string
  readonly browserSafetyBackupId?: string
  readonly createdAt: string
  readonly expiresAt: string
  readonly usedAt?: string
  readonly journalId?: string
}

export type RestoreServiceOptions = CanvasBackupStoreOptions & {
  readonly restoreTokenTtlMs?: number
  readonly restoreLimits?: Partial<BackupLimits>
  readonly afterRestoreJournalPhase?: (
    phase: RestoreJournalPhase,
    journal: RestoreJournal
  ) => Promise<void> | void
  readonly afterRestoreCurrentPublish?: (
    journal: RestoreJournal
  ) => Promise<void> | void
}

export type RestoreServiceErrorCode =
  | "browser-base-not-preserved"
  | "current-revision-conflict"
  | "pre-restore-backup-required"
  | "restore-archive-invalid"
  | "restore-journal-corrupt"
  | "restore-journal-missing"
  | "restore-locked"
  | "restore-materialization-failed"
  | "restore-state-conflict"
  | "restore-token-expired"
  | "restore-token-invalid"
  | "restore-token-used"
  | "restore-verification-mismatch"

export class RestoreServiceError extends Error {
  readonly name = "RestoreServiceError"

  constructor(
    readonly code: RestoreServiceErrorCode,
    message: string,
    readonly status: number
  ) {
    super(message)
    Object.setPrototypeOf(this, new.target.prototype)
  }
}
