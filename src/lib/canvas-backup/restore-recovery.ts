import { getStoredCanvasBackup } from "./create"
import {
  requireRestoreJournal,
  setRestoreJournalRollback,
  transitionRestoreJournal,
} from "./journal"
import { publishInspectedRestore } from "./restore-state"
import { advanceStagedRestore } from "./restore-commit"
import {
  RestoreServiceError,
  type RestoreJournal,
  type RestoreServiceOptions,
} from "./restore-contract"
import type { CanvasRestorePayload } from "./restore-types"
import {
  inspectForRestore,
  inspectJournalStaging,
  inspectPreRestoreBackup,
  readPendingAndCleanupLock,
  requireCurrent,
  restorePayload,
  revisionConflict,
  verificationMismatch,
} from "./restore-validation"

export async function readPendingCanvasRestore(
  options: RestoreServiceOptions = {}
): Promise<RestoreJournal | null> {
  return readPendingAndCleanupLock(options)
}

export async function continueCanvasRestore(
  input: { readonly journalId: string },
  options: RestoreServiceOptions = {}
): Promise<CanvasRestorePayload> {
  const journal = await requireRestoreJournal(input.journalId, options)
  const inspected = journal.mode === "rollback"
    ? await inspectPreRestoreBackup(journal, options)
    : await inspectJournalStaging(journal, options)
  if (journal.phase === "staged") return advanceStagedRestore(journal, inspected, options)
  if (journal.phase === "server-committed" || journal.phase === "browser-imported") {
    return restorePayload(journal, inspected, journal.expectedBrowserRevision)
  }
  throw stateConflict("恢复操作已经完成")
}

export async function rollbackCanvasRestore(
  input: { readonly journalId: string },
  options: RestoreServiceOptions = {}
): Promise<CanvasRestorePayload> {
  const journal = await requireRestoreJournal(input.journalId, options)
  if (journal.phase === "verified") throw stateConflict("恢复操作已经完成")
  const inspected = await inspectPreRestoreBackup(journal, options)
  const rollbackJournal = await setRollbackMode(journal, options)
  return restorePayload(rollbackJournal, inspected, journal.preRestoreRevision)
}

export async function markCanvasRestoreBrowserImported(
  input: { readonly journalId: string; readonly revision: string },
  options: RestoreServiceOptions = {}
): Promise<RestoreJournal> {
  const journal = await requireRestoreJournal(input.journalId, options)
  if (journal.phase !== "server-committed" || input.revision !== journal.expectedBrowserRevision) {
    verificationMismatch()
  }
  return transitionRestoreJournal(
    {
      journalId: journal.id,
      expectedPhase: "server-committed",
      phase: "browser-imported",
    },
    options
  )
}

export async function verifyCanvasRestore(
  input: { readonly journalId: string; readonly revision: string },
  options: RestoreServiceOptions = {}
): Promise<RestoreJournal> {
  const journal = await requireRestoreJournal(input.journalId, options)
  if (journal.phase !== "browser-imported" || input.revision !== journal.expectedBrowserRevision) {
    verificationMismatch()
  }
  if (journal.mode === "rollback") {
    const preRestore = await getStoredCanvasBackup(journal.preRestoreBackupId, options)
    await publishInspectedRestore(
      inspectForRestore(preRestore.bytes, options),
      journal.targetRevision,
      options
    )
  } else {
    const current = await requireCurrent(options)
    if (current.revision !== journal.targetRevision) revisionConflict()
  }
  return transitionRestoreJournal(
    {
      journalId: journal.id,
      expectedPhase: "browser-imported",
      phase: "verified",
    },
    options
  )
}

async function setRollbackMode(
  journal: RestoreJournal,
  options: RestoreServiceOptions
) {
  if (journal.phase === "staged") {
    return transitionRestoreJournal(
      {
        journalId: journal.id,
        expectedPhase: "staged",
        phase: "server-committed",
        mode: "rollback",
        expectedBrowserRevision: journal.preRestoreRevision,
      },
      options
    )
  }
  if (journal.phase === "server-committed" || journal.phase === "browser-imported") {
    return setRestoreJournalRollback(journal.id, options)
  }
  throw stateConflict("恢复状态不允许回滚")
}

function stateConflict(message: string) {
  return new RestoreServiceError("restore-state-conflict", message, 409)
}
