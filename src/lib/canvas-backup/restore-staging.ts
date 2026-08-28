import { createHash, randomBytes } from "node:crypto"
import { constants as fsConstants } from "node:fs"
import { lstat, open, readFile, readdir, rename, rm } from "node:fs/promises"
import { join } from "node:path"

import {
  assertSafeUserDataPath,
  fsyncDirectory,
} from "../canvas/user-data-root"
import { ensureCanvasBackupArea, inspectCanvasBackupArea } from "./project-scope"
import { createFreshStagingRoot } from "./paths"
import { isPlainObject, stableStringify } from "./schema"
import { isMissing } from "./store"
import {
  RESTORE_STAGING_FORMAT,
  RESTORE_STAGING_SCHEMA_VERSION,
  RestoreServiceError,
  type RestoreServiceOptions,
  type RestoreStagingRecord,
} from "./restore-contract"

const ARCHIVE_FILE = "archive.zip"
const RECORD_FILE = "staging.json"
const HEX_SHA256 = /^[a-f0-9]{64}$/
const SAFE_ID = /^[a-z0-9][a-z0-9_-]{0,127}$/

export async function createRestoreStaging(
  input: {
    readonly stagingId: string
    readonly tokenHash: string
    readonly archiveSha256: string
    readonly targetRevision: string
    readonly serverBaseRevision: string
    readonly browserBaseRevision: string
    readonly browserSafetyBackupId?: string
    readonly createdAt: string
    readonly expiresAt: string
    readonly archive: Uint8Array
  },
  options: RestoreServiceOptions
): Promise<RestoreStagingRecord> {
  const parent = await ensureCanvasBackupArea("staging", options)
  const directory = await createFreshStagingRoot(parent, input.stagingId)
  const record = parseRestoreStagingRecord({
    format: RESTORE_STAGING_FORMAT,
    schemaVersion: RESTORE_STAGING_SCHEMA_VERSION,
    stagingId: input.stagingId,
    tokenHash: input.tokenHash,
    archiveSha256: input.archiveSha256,
    targetRevision: input.targetRevision,
    serverBaseRevision: input.serverBaseRevision,
    browserBaseRevision: input.browserBaseRevision,
    ...(input.browserSafetyBackupId
      ? { browserSafetyBackupId: input.browserSafetyBackupId }
      : {}),
    createdAt: input.createdAt,
    expiresAt: input.expiresAt,
  })
  try {
    await writeNewFile(join(directory, ARCHIVE_FILE), input.archive)
    await writeNewFile(join(directory, RECORD_FILE), stableStringify(record))
    await fsyncDirectory(directory)
    await fsyncDirectory(parent)
    return record
  } catch (error) {
    await rm(directory, { recursive: true, force: true })
    throw error
  }
}

export async function readRestoreStaging(
  stagingId: string,
  options: RestoreServiceOptions
) {
  if (!HEX_SHA256.test(stagingId)) throw invalidToken()
  try {
    const root = await inspectCanvasBackupArea("staging", options)
    const directory = join(root, stagingId)
    const recordPath = join(directory, RECORD_FILE)
    const archivePath = join(directory, ARCHIVE_FILE)
    await assertSafeUserDataPath(recordPath, options)
    await assertSafeUserDataPath(archivePath, options)
    const [recordRaw, archive] = await Promise.all([
      readFile(recordPath, "utf8"),
      readFile(archivePath),
    ])
    const parsed: unknown = JSON.parse(recordRaw)
    const record = parseRestoreStagingRecord(parsed)
    if (record.stagingId !== stagingId) throw invalidToken()
    return { record, archive }
  } catch (error) {
    if (error instanceof RestoreServiceError) throw error
    throw invalidToken()
  }
}

export async function updateRestoreStaging(
  record: RestoreStagingRecord,
  options: RestoreServiceOptions
) {
  const root = await inspectCanvasBackupArea("staging", options)
  const path = join(root, record.stagingId, RECORD_FILE)
  await assertSafeUserDataPath(path, options)
  const directory = join(root, record.stagingId)
  const temporary = join(directory, `.staging-${randomBytes(12).toString("hex")}.tmp`)
  await writeNewFile(temporary, stableStringify(parseRestoreStagingRecord(record)))
  try {
    const handle = await open(temporary, fsConstants.O_RDONLY)
    await handle.close()
    await rename(temporary, path)
    await fsyncDirectory(directory)
  } finally {
    await rm(temporary, { force: true })
  }
}

export async function removeRestoreStaging(
  stagingId: string,
  options: RestoreServiceOptions
) {
  if (!HEX_SHA256.test(stagingId)) return
  const root = await inspectCanvasBackupArea("staging", options)
  const path = join(root, stagingId)
  await assertSafeUserDataPath(path, options)
  await rm(path, { recursive: true, force: true })
}

export async function listRestoreStaging(options: RestoreServiceOptions) {
  let root: string
  try {
    root = await inspectCanvasBackupArea("staging", options)
  } catch (error) {
    if (isMissing(error)) return []
    throw error
  }
  const records: RestoreStagingRecord[] = []
  for (const name of await readdir(root)) {
    if (!HEX_SHA256.test(name)) continue
    const directory = join(root, name)
    await assertSafeUserDataPath(directory, options)
    const entry = await lstat(directory)
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue
    try {
      const parsed: unknown = JSON.parse(
        await readFile(join(directory, RECORD_FILE), "utf8")
      )
      records.push(parseRestoreStagingRecord(parsed))
    } catch {
      continue
    }
  }
  return records
}

export function tokenDigest(token: string) {
  return createHash("sha256").update(token).digest("hex")
}

export function archiveDigest(archive: Uint8Array) {
  return createHash("sha256").update(archive).digest("hex")
}

function parseRestoreStagingRecord(input: unknown): RestoreStagingRecord {
  if (!isPlainObject(input)) throw invalidToken()
  const allowed = new Set([
    "format",
    "schemaVersion",
    "stagingId",
    "tokenHash",
    "archiveSha256",
    "targetRevision",
    "serverBaseRevision",
    "browserBaseRevision",
    "browserSafetyBackupId",
    "createdAt",
    "expiresAt",
    "usedAt",
    "journalId",
  ])
  if (
    Object.keys(input).some((key) => !allowed.has(key)) ||
    input.format !== RESTORE_STAGING_FORMAT ||
    input.schemaVersion !== RESTORE_STAGING_SCHEMA_VERSION ||
    !isHash(input.stagingId) ||
    !isHash(input.tokenHash) ||
    !isHash(input.archiveSha256) ||
    !isHash(input.targetRevision) ||
    !isHash(input.serverBaseRevision) ||
    !isHash(input.browserBaseRevision) ||
    !isOptionalSafeId(input.browserSafetyBackupId) ||
    !isIso(input.createdAt) ||
    !isIso(input.expiresAt) ||
    !isOptionalIso(input.usedAt) ||
    !isOptionalSafeId(input.journalId)
  ) throw invalidToken()
  return {
    format: RESTORE_STAGING_FORMAT,
    schemaVersion: RESTORE_STAGING_SCHEMA_VERSION,
    stagingId: input.stagingId,
    tokenHash: input.tokenHash,
    archiveSha256: input.archiveSha256,
    targetRevision: input.targetRevision,
    serverBaseRevision: input.serverBaseRevision,
    browserBaseRevision: input.browserBaseRevision,
    ...(typeof input.browserSafetyBackupId === "string"
      ? { browserSafetyBackupId: input.browserSafetyBackupId }
      : {}),
    createdAt: input.createdAt,
    expiresAt: input.expiresAt,
    ...(typeof input.usedAt === "string" ? { usedAt: input.usedAt } : {}),
    ...(typeof input.journalId === "string" ? { journalId: input.journalId } : {}),
  }
}

async function writeNewFile(path: string, bytes: Uint8Array | string) {
  const handle = await open(
    path,
    fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
    0o600
  )
  try {
    await handle.writeFile(bytes)
    await handle.sync()
  } finally {
    await handle.close()
  }
}

function isHash(value: unknown): value is string {
  return typeof value === "string" && HEX_SHA256.test(value)
}

function isOptionalSafeId(value: unknown) {
  return value === undefined || (typeof value === "string" && SAFE_ID.test(value))
}

function isIso(value: unknown): value is string {
  if (typeof value !== "string") return false
  const milliseconds = Date.parse(value)
  return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString() === value
}

function isOptionalIso(value: unknown) {
  return value === undefined || isIso(value)
}

function invalidToken() {
  return new RestoreServiceError("restore-token-invalid", "恢复令牌无效", 409)
}
