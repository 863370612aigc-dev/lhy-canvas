import { isPlainObject } from "./schema"
import {
  RESTORE_JOURNAL_FORMAT,
  RESTORE_JOURNAL_SCHEMA_VERSION,
  RestoreServiceError,
  type RestoreJournal,
  type RestoreJournalPhase,
} from "./restore-contract"

const HEX_SHA256 = /^[a-f0-9]{64}$/
const SAFE_ID = /^[a-z0-9][a-z0-9_-]{0,127}$/
export function parseRestoreJournal(input: unknown): RestoreJournal {
  if (!isPlainObject(input)) throw corruptJournal()
  const allowed = new Set([
    "format",
    "schemaVersion",
    "id",
    "phase",
    "mode",
    "stagingId",
    "archiveSha256",
    "targetRevision",
    "preRestoreRevision",
    "preRestoreBackupId",
    "serverBaseRevision",
    "browserBaseRevision",
    "expectedBrowserRevision",
    "createdAt",
    "updatedAt",
  ])
  if (
    Object.keys(input).some((key) => !allowed.has(key)) ||
    input.format !== RESTORE_JOURNAL_FORMAT ||
    input.schemaVersion !== RESTORE_JOURNAL_SCHEMA_VERSION ||
    typeof input.id !== "string" ||
    !SAFE_ID.test(input.id) ||
    !isRestorePhase(input.phase) ||
    (input.mode !== "restore" && input.mode !== "rollback") ||
    typeof input.stagingId !== "string" ||
    !HEX_SHA256.test(input.stagingId) ||
    typeof input.archiveSha256 !== "string" ||
    !HEX_SHA256.test(input.archiveSha256) ||
    typeof input.targetRevision !== "string" ||
    !HEX_SHA256.test(input.targetRevision) ||
    typeof input.preRestoreRevision !== "string" ||
    !HEX_SHA256.test(input.preRestoreRevision) ||
    typeof input.preRestoreBackupId !== "string" ||
    !SAFE_ID.test(input.preRestoreBackupId) ||
    typeof input.serverBaseRevision !== "string" ||
    !HEX_SHA256.test(input.serverBaseRevision) ||
    typeof input.browserBaseRevision !== "string" ||
    !HEX_SHA256.test(input.browserBaseRevision) ||
    typeof input.expectedBrowserRevision !== "string" ||
    !HEX_SHA256.test(input.expectedBrowserRevision) ||
    typeof input.createdAt !== "string" ||
    !isCanonicalIsoDate(input.createdAt) ||
    typeof input.updatedAt !== "string" ||
    !isCanonicalIsoDate(input.updatedAt)
  ) throw corruptJournal()
  return {
    format: RESTORE_JOURNAL_FORMAT,
    schemaVersion: RESTORE_JOURNAL_SCHEMA_VERSION,
    id: input.id,
    phase: input.phase,
    mode: input.mode,
    stagingId: input.stagingId,
    archiveSha256: input.archiveSha256,
    targetRevision: input.targetRevision,
    preRestoreRevision: input.preRestoreRevision,
    preRestoreBackupId: input.preRestoreBackupId,
    serverBaseRevision: input.serverBaseRevision,
    browserBaseRevision: input.browserBaseRevision,
    expectedBrowserRevision: input.expectedBrowserRevision,
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
  }
}

function isRestorePhase(value: unknown): value is RestoreJournalPhase {
  return value === "staged" ||
    value === "server-committed" ||
    value === "browser-imported" ||
    value === "verified"
}

export function corruptJournal() {
  return new RestoreServiceError("restore-journal-corrupt", "Restore journal is corrupt", 422)
}

function isCanonicalIsoDate(value: string) {
  const milliseconds = Date.parse(value)
  return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString() === value
}
