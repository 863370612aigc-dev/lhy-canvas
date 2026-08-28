import { constants as fsConstants } from "node:fs"
import { open, readFile, rm } from "node:fs/promises"
import { join } from "node:path"

import {
  assertSafeUserDataPath,
  fsyncDirectory,
} from "../canvas/user-data-root"
import { ensureCanvasBackupArea, inspectCanvasBackupArea } from "./project-scope"
import { isPlainObject, stableStringify } from "./schema"
import { isMissing, storeNow } from "./store"
import {
  RestoreServiceError,
  type RestoreJournal,
  type RestoreServiceOptions,
} from "./restore-contract"

const LOCK_FORMAT = "lhy-canvas-restore-lock"
const LOCK_SCHEMA_VERSION = 1
const LOCK_FILE = "restore.lock"
const SAFE_ID = /^[a-z0-9][a-z0-9_-]{0,127}$/

export async function acquireRestoreLock(
  journal: RestoreJournal,
  options: RestoreServiceOptions
) {
  if (!SAFE_ID.test(journal.id)) throw invalidLock()
  const root = await ensureCanvasBackupArea("journal", options)
  const path = join(root, LOCK_FILE)
  await assertSafeUserDataPath(path, options)
  let handle
  try {
    handle = await open(
      path,
      fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
      0o600
    )
  } catch (error) {
    if (isNodeError(error) && error.code === "EEXIST") {
      throw new RestoreServiceError("restore-locked", "已有恢复操作尚未完成", 423)
    }
    throw invalidLock()
  }
  try {
    await handle.writeFile(stableStringify({
      format: LOCK_FORMAT,
      schemaVersion: LOCK_SCHEMA_VERSION,
      journal,
      createdAt: storeNow(options).toISOString(),
    }))
    await handle.sync()
  } finally {
    await handle.close()
  }
  await fsyncDirectory(root)
}

export async function readRestoreLockJournal(
  options: RestoreServiceOptions
): Promise<unknown | null> {
  try {
    const root = await inspectCanvasBackupArea("journal", options)
    const path = join(root, LOCK_FILE)
    await assertSafeUserDataPath(path, options)
    const raw: unknown = JSON.parse(await readFile(path, "utf8"))
    if (
      !isPlainObject(raw) ||
      raw.format !== LOCK_FORMAT ||
      raw.schemaVersion !== LOCK_SCHEMA_VERSION ||
      !isPlainObject(raw.journal) ||
      typeof raw.createdAt !== "string" ||
      Object.keys(raw).some((key) => !["format", "schemaVersion", "journal", "createdAt"].includes(key))
    ) throw invalidLock()
    return raw.journal
  } catch (error) {
    if (isMissing(error)) return null
    if (error instanceof RestoreServiceError) throw error
    throw invalidLock()
  }
}

export async function releaseRestoreLock(
  journalId: string,
  options: RestoreServiceOptions
) {
  let root: string
  try {
    root = await inspectCanvasBackupArea("journal", options)
  } catch (error) {
    if (isMissing(error)) return
    throw error
  }
  const path = join(root, LOCK_FILE)
  await assertSafeUserDataPath(path, options)
  let raw: unknown
  try {
    raw = JSON.parse(await readFile(path, "utf8"))
  } catch (error) {
    if (error instanceof Error && isMissing(error)) return
    throw invalidLock()
  }
  if (
    !isPlainObject(raw) ||
    !isPlainObject(raw.journal) ||
    raw.journal.id !== journalId
  ) throw invalidLock()
  await rm(path, { force: true })
  await fsyncDirectory(root)
}

function invalidLock() {
  return new RestoreServiceError("restore-locked", "恢复锁状态无效", 423)
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error
}
