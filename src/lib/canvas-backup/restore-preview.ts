import { randomBytes } from "node:crypto"

import { BackupContractError } from "./schema"
import { getStoredCanvasBackup } from "./create"
import {
  archiveDigest,
  createRestoreStaging,
  listRestoreStaging,
  removeRestoreStaging,
  tokenDigest,
} from "./restore-staging"
import {
  DEFAULT_RESTORE_TOKEN_TTL_MS,
  type RestoreServiceOptions,
} from "./restore-contract"
import type {
  CanvasRestorePreview,
  PreviewCanvasRestoreInput,
  RestorePreviewSource,
} from "./restore-types"
import {
  inspectForRestore,
  readPendingAndCleanupLock,
  requireCurrent,
  requireBrowserBasePreserved,
  restoreLocked,
  storeNowMs,
} from "./restore-validation"
import { resolveBackupLimits } from "./zip-metadata"

export async function previewCanvasRestore(
  input: PreviewCanvasRestoreInput,
  options: RestoreServiceOptions = {}
): Promise<CanvasRestorePreview> {
  if (await readPendingAndCleanupLock(options)) restoreLocked()
  const current = await requireCurrent(options)
  await requireBrowserBasePreserved(
    {
      browserBaseRevision: input.browserBaseRevision,
      browserSafetyBackupId: input.browserSafetyBackupId,
      serverBaseRevision: current.revision,
    },
    options
  )
  const archive = await readPreviewArchive(input.source, options)
  const limits = resolveBackupLimits(options.restoreLimits)
  if (archive.byteLength > limits.maxArchiveBytes) {
    throw new BackupContractError(
      "archive-too-large",
      "Backup archive exceeds the input limit",
      413
    )
  }
  const archiveSha256 = archiveDigest(archive)
  const inspected = inspectForRestore(archive, options)
  const token = randomBytes(32).toString("base64url")
  const now = storeNowMs(options)
  const expiresAt = new Date(
    now + (options.restoreTokenTtlMs ?? DEFAULT_RESTORE_TOKEN_TTL_MS)
  ).toISOString()
  await createRestoreStaging(
    {
      stagingId: tokenDigest(`${token}\n${archiveSha256}`),
      tokenHash: tokenDigest(token),
      archiveSha256,
      targetRevision: inspected.revision,
      serverBaseRevision: current.revision,
      browserBaseRevision: input.browserBaseRevision,
      browserSafetyBackupId: input.browserSafetyBackupId,
      createdAt: new Date(now).toISOString(),
      expiresAt,
      archive,
    },
    options
  )
  return {
    token,
    archiveSha256,
    targetRevision: inspected.revision,
    serverBaseRevision: current.revision,
    browserBaseRevision: input.browserBaseRevision,
    expiresAt,
    canvas: inspected.canvas,
    graph: inspected.graph,
    imageCount: inspected.graph.mediaReferences.filter((entry) => entry.kind === "image")
      .length,
    videoCount: inspected.graph.mediaReferences.filter((entry) => entry.kind === "video")
      .length,
    warnings: inspected.revision === current.revision ? ["same-revision"] : [],
    conflicts: input.browserBaseRevision === current.revision
      ? []
      : ["browser-server-revision"],
    backupVersion: inspected.manifest.schemaVersion,
    appVersion: inspected.manifest.appVersion,
    schemaVersion: inspected.manifest.schemaVersion,
  }
}

export async function cleanupExpiredRestoreStaging(
  options: RestoreServiceOptions = {}
): Promise<{ readonly removed: number }> {
  const active = await readPendingAndCleanupLock(options)
  const now = storeNowMs(options)
  let removed = 0
  for (const record of await listRestoreStaging(options)) {
    if (active?.stagingId === record.stagingId || Date.parse(record.expiresAt) > now) continue
    await removeRestoreStaging(record.stagingId, options)
    removed += 1
  }
  return { removed }
}

async function readPreviewArchive(
  source: RestorePreviewSource,
  options: RestoreServiceOptions
) {
  switch (source.kind) {
    case "stored":
      return (await getStoredCanvasBackup(source.backupId, options)).bytes
    case "upload":
      return Buffer.from(source.bytes)
  }
}
