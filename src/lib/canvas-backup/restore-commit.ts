import { randomBytes } from "node:crypto"

import { getStoredCanvasBackup } from "./create"
import { startRestoreJournal, transitionRestoreJournal } from "./journal"
import {
  archiveDigest,
  listRestoreStaging,
  readRestoreStaging,
  tokenDigest,
  updateRestoreStaging,
} from "./restore-staging"
import { publishInspectedRestore } from "./restore-state"
import {
  RestoreServiceError,
  type RestoreJournal,
  type RestoreServiceOptions,
  type RestoreStagingRecord,
} from "./restore-contract"
import type { CanvasRestorePayload } from "./restore-types"
import {
  inspectForRestore,
  invalidToken,
  readPendingAndCleanupLock,
  requireCurrent,
  requireBrowserBasePreserved,
  restoreLocked,
  restorePayload,
  revisionConflict,
  storeNowMs,
} from "./restore-validation"

export async function commitCanvasRestore(
  input: {
    readonly token: string
    readonly serverBaseRevision: string
    readonly browserBaseRevision: string
    readonly preRestoreBackupId: string
  },
  options: RestoreServiceOptions = {}
): Promise<CanvasRestorePayload> {
  if (await readPendingAndCleanupLock(options)) restoreLocked()
  const located = await findStagingByToken(input.token, options)
  const staging = validateCommitBinding(located.record, input, options)
  const current = await requireCurrent(options)
  if (current.revision !== staging.serverBaseRevision) revisionConflict()
  await requireBrowserBasePreserved(staging, options)
  const preRestore = await getStoredCanvasBackup(input.preRestoreBackupId, options)
  if (
    preRestore.summary.reason !== "pre-restore" ||
    preRestore.summary.integrity !== "verified" ||
    preRestore.summary.revision !== current.revision
  ) {
    throw new RestoreServiceError(
      "pre-restore-backup-required",
      "必须先创建并验证同一基础版本的恢复前安全备份",
      409
    )
  }
  if (archiveDigest(located.archive) !== staging.archiveSha256) invalidToken()
  const inspected = inspectForRestore(located.archive, options)
  if (inspected.revision !== staging.targetRevision) invalidToken()
  const journalId = `restore_${randomBytes(16).toString("hex")}`
  await updateRestoreStaging(
    {
      ...staging,
      usedAt: new Date(storeNowMs(options)).toISOString(),
      journalId,
    },
    options
  )
  const journal = await startRestoreJournal(
      {
        id: journalId,
        stagingId: staging.stagingId,
        archiveSha256: staging.archiveSha256,
        targetRevision: staging.targetRevision,
        preRestoreRevision: current.revision,
        preRestoreBackupId: input.preRestoreBackupId,
        serverBaseRevision: staging.serverBaseRevision,
        browserBaseRevision: staging.browserBaseRevision,
        expectedBrowserRevision: staging.targetRevision,
      },
      options
    )
  await options.afterRestoreJournalPhase?.("staged", journal)
  return advanceStagedRestore(journal, inspected, options)
}

export async function advanceStagedRestore(
  journal: RestoreJournal,
  inspected: ReturnType<typeof inspectForRestore>,
  options: RestoreServiceOptions
): Promise<CanvasRestorePayload> {
  const published = await publishInspectedRestore(
    inspected,
    journal.serverBaseRevision,
    options
  )
  if (published.changed) {
    await options.afterRestoreCurrentPublish?.(journal)
  }
  const committed = await transitionRestoreJournal(
    { journalId: journal.id, expectedPhase: "staged", phase: "server-committed" },
    options
  )
  return restorePayload(committed, inspected, inspected.revision)
}

async function findStagingByToken(token: string, options: RestoreServiceOptions) {
  if (!/^[A-Za-z0-9_-]{40,}$/.test(token)) invalidToken()
  const tokenHash = tokenDigest(token)
  const candidates = await listRestoreStaging(options)
  const record = candidates.find((candidate) => candidate.tokenHash === tokenHash)
  if (!record) invalidToken()
  return readRestoreStaging(record.stagingId, options)
}

function validateCommitBinding(
  staging: RestoreStagingRecord,
  input: {
    readonly serverBaseRevision: string
    readonly browserBaseRevision: string
  },
  options: RestoreServiceOptions
) {
  if (staging.usedAt) {
    throw new RestoreServiceError("restore-token-used", "恢复令牌已经使用", 409)
  }
  if (Date.parse(staging.expiresAt) <= storeNowMs(options)) {
    throw new RestoreServiceError("restore-token-expired", "恢复令牌已经过期", 409)
  }
  if (
    staging.serverBaseRevision !== input.serverBaseRevision ||
    staging.browserBaseRevision !== input.browserBaseRevision
  ) invalidToken()
  return staging
}
