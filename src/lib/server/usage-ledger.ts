import { appendFile, readFile, readdir, rm } from "node:fs/promises"
import { join } from "node:path"

import {
  ensureUserDataArea,
  inspectUserDataArea,
  type UserDataRootOptions,
} from "@/lib/canvas/user-data-root"
import { parseUsageLine, type UsageRecord } from "@/lib/canvas/usage-record"

/** Month files older than this are deleted the next time the ledger is written. */
export const USAGE_RETENTION_MONTHS = 12

/** Most records a single read will hand back, newest kept. */
export const USAGE_READ_LIMIT = 20_000

const MONTH_FILE = /^(\d{4})-(\d{2})\.ndjson$/

function monthFileName(at: string) {
  const time = Date.parse(at)
  const date = new Date(Number.isFinite(time) ? time : Date.now())
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}.ndjson`
}

function monthsBack(count: number, now: Date) {
  const names: string[] = []
  for (let offset = 0; offset < count; offset += 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1))
    names.push(
      `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}.ndjson`
    )
  }
  return names
}

/**
 * Append one line to the ledger.
 *
 * Never throws, and reports whether it wrote. A generation that succeeded must
 * not be reported as failed because the machine could not store a log line —
 * the ledger is an observation of the work, not part of it.
 *
 * Callers await it even so. One append costs a fraction of a millisecond
 * against a generation that took seconds, and awaiting is what guarantees the
 * line is on disk before the response goes out, rather than racing a process
 * that may be about to exit.
 *
 * Files are sharded by UTC month so the ledger cannot grow without bound and
 * so old months can be dropped by deleting a whole file rather than by
 * rewriting a live one.
 */
export async function appendUsageRecord(
  record: UsageRecord,
  options: UserDataRootOptions = {}
): Promise<boolean> {
  try {
    const directory = await ensureUserDataArea("usage", options)
    await appendFile(
      join(directory, monthFileName(record.at)),
      `${JSON.stringify(record)}\n`,
      "utf8"
    )
    return true
  } catch {
    return false
  }
}

/**
 * Read the recent ledger, newest last.
 *
 * A torn final line — a crash between the write and the newline — costs that
 * one line and nothing else, which is the whole reason the ledger is NDJSON
 * rather than one JSON array.
 */
export async function readUsageRecords(
  options: UserDataRootOptions & { readonly months?: number; readonly now?: Date } = {}
): Promise<UsageRecord[]> {
  const months = Math.max(1, Math.trunc(options.months ?? 2))
  const now = options.now ?? new Date()
  let directory: string
  try {
    directory = await inspectUserDataArea("usage", options)
  } catch {
    return []
  }

  const records: UsageRecord[] = []
  for (const name of monthsBack(months, now).reverse()) {
    let contents: string
    try {
      contents = await readFile(join(directory, name), "utf8")
    } catch {
      continue
    }
    for (const line of contents.split("\n")) {
      const record = parseUsageLine(line)
      if (record) records.push(record)
    }
  }

  records.sort((a, b) => a.at.localeCompare(b.at))
  return records.length > USAGE_READ_LIMIT ? records.slice(-USAGE_READ_LIMIT) : records
}

/**
 * Delete month files past the retention window.
 *
 * Anything that is not a month file is left alone: this runs inside a
 * directory under the user's data root, and a cleanup that deletes what it
 * does not recognise is how unrelated data disappears.
 */
export async function pruneUsageLedger(
  options: UserDataRootOptions & { readonly now?: Date } = {}
): Promise<number> {
  const now = options.now ?? new Date()
  const keep = new Set(monthsBack(USAGE_RETENTION_MONTHS, now))
  let directory: string
  try {
    directory = await inspectUserDataArea("usage", options)
  } catch {
    return 0
  }

  let removed = 0
  let entries: string[]
  try {
    entries = await readdir(directory)
  } catch {
    return 0
  }
  for (const name of entries) {
    if (!MONTH_FILE.test(name) || keep.has(name)) continue
    try {
      await rm(join(directory, name), { force: true })
      removed += 1
    } catch {
      // A file we cannot delete is not a reason to abandon the rest.
    }
  }
  return removed
}
