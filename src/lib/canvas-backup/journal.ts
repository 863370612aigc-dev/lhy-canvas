import { readFile } from "node:fs/promises"
import { join } from "node:path"

import {
  assertSafeUserDataPath,
} from "../canvas/user-data-root"
import { ensureCanvasBackupArea, inspectCanvasBackupArea } from "./project-scope"
import { stableStringify } from "./schema"
import { atomicWriteStoreFile, isMissing, storeNow } from "./store"
import {
  acquireRestoreLock,
  readRestoreLockJournal,
  releaseRestoreLock,
} from "./restore-lock"
import { corruptJournal, parseRestoreJournal } from "./restore-journal-schema"
import {
  RESTORE_JOURNAL_FORMAT,
  RESTORE_JOURNAL_SCHEMA_VERSION,
  RestoreServiceError,
  type RestoreJournal,
  type RestoreJournalPhase,
  type RestoreServiceOptions,
} from "./restore-contract"

type StartRestoreJournalInput = Omit<
  RestoreJournal,
  "format" | "schemaVersion" | "phase" | "mode" | "createdAt" | "updatedAt"
>

const JOURNAL_FILE_NAME = "active.json"
const NEXT_PHASE: Readonly<Partial<Record<RestoreJournalPhase, RestoreJournalPhase>>> = {
  staged: "server-committed",
  "server-committed": "browser-imported",
  "browser-imported": "verified",
}

export async function readRestoreJournal(
  options: RestoreServiceOptions = {}
): Promise<RestoreJournal | null> {
  try {
    const root = await inspectCanvasBackupArea("journal", options)
    const path = join(root, JOURNAL_FILE_NAME)
    await assertSafeUserDataPath(path, options)
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"))
    return parseRestoreJournal(parsed)
  } catch (error) {
    if (isMissing(error)) {
      const locked = await readRestoreLockJournal(options)
      return locked ? parseRestoreJournal(locked) : null
    }
    if (error instanceof RestoreServiceError) throw error
    throw corruptJournal()
  }
}

export async function readPendingRestoreJournal(
  options: RestoreServiceOptions = {}
): Promise<RestoreJournal | null> {
  const journal = await readRestoreJournal(options)
  return journal?.phase === "verified" ? null : journal
}

export async function getActivePreRestoreBackupIds(
  options: RestoreServiceOptions = {}
): Promise<ReadonlySet<string>> {
  const journal = await readPendingRestoreJournal(options)
  return journal ? new Set([journal.preRestoreBackupId]) : new Set()
}

export async function startRestoreJournal(
  input: StartRestoreJournalInput,
  options: RestoreServiceOptions = {}
): Promise<RestoreJournal> {
  if (await readPendingRestoreJournal(options)) {
    throw new RestoreServiceError("restore-locked", "Restore is already pending", 423)
  }
  const timestamp = storeNow(options).toISOString()
  const journal = parseRestoreJournal({
    format: RESTORE_JOURNAL_FORMAT,
    schemaVersion: RESTORE_JOURNAL_SCHEMA_VERSION,
    ...input,
    phase: "staged",
    mode: "restore",
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  await acquireRestoreLock(journal, options)
  try {
    await writeRestoreJournal(journal, options)
    return journal
  } catch (error) {
    await releaseRestoreLock(journal.id, options)
    throw error
  }
}

export async function transitionRestoreJournal(
  input: {
    readonly journalId: string
    readonly expectedPhase: RestoreJournalPhase
    readonly phase: RestoreJournalPhase
    readonly mode?: RestoreJournal["mode"]
    readonly expectedBrowserRevision?: string
  },
  options: RestoreServiceOptions = {}
): Promise<RestoreJournal> {
  const journal = await requireRestoreJournal(input.journalId, options)
  if (journal.phase !== input.expectedPhase || NEXT_PHASE[journal.phase] !== input.phase) {
    throw new RestoreServiceError(
      "restore-state-conflict",
      "Restore state changed; refresh and retry",
      409
    )
  }
  const transitioned = parseRestoreJournal({
    ...journal,
    phase: input.phase,
    mode: input.mode ?? journal.mode,
    expectedBrowserRevision:
      input.expectedBrowserRevision ?? journal.expectedBrowserRevision,
    updatedAt: storeNow(options).toISOString(),
  })
  await writeRestoreJournal(transitioned, options)
  try {
    await options.afterRestoreJournalPhase?.(transitioned.phase, transitioned)
    return transitioned
  } finally {
    if (transitioned.phase === "verified") {
      await releaseRestoreLock(transitioned.id, options)
    }
  }
}

export async function setRestoreJournalRollback(
  journalId: string,
  options: RestoreServiceOptions = {}
): Promise<RestoreJournal> {
  const journal = await requireRestoreJournal(journalId, options)
  if (journal.phase !== "server-committed" && journal.phase !== "browser-imported") {
    throw new RestoreServiceError("restore-state-conflict", "Restore cannot roll back", 409)
  }
  const rollback = parseRestoreJournal({
    ...journal,
    phase: "server-committed",
    mode: "rollback",
    expectedBrowserRevision: journal.preRestoreRevision,
    updatedAt: storeNow(options).toISOString(),
  })
  await writeRestoreJournal(rollback, options)
  return rollback
}

export async function requireRestoreJournal(
  journalId: string,
  options: RestoreServiceOptions = {}
): Promise<RestoreJournal> {
  const journal = await readRestoreJournal(options)
  if (!journal || journal.id !== journalId) {
    throw new RestoreServiceError("restore-journal-missing", "Restore journal is missing", 404)
  }
  return journal
}

async function writeRestoreJournal(
  journal: RestoreJournal,
  options: RestoreServiceOptions
) {
  const root = await ensureCanvasBackupArea("journal", options)
  const path = join(root, JOURNAL_FILE_NAME)
  await atomicWriteStoreFile(path, stableStringify(journal), options)
}
