import { readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { ensureCanvasBackupArea } from "./project-scope"
import {
  RESTORE_JOURNAL_FORMAT,
  RESTORE_JOURNAL_SCHEMA_VERSION,
  RestoreServiceError,
  type RestoreJournal,
} from "./restore-contract"
import {
  acquireRestoreLock,
  readRestoreLockJournal,
  releaseRestoreLock,
} from "./restore-lock"
import { makeTemporaryStore } from "./store-test-fixtures"

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

async function makeStore() {
  const fixture = await makeTemporaryStore("lhy-restore-lock-")
  cleanup.push(fixture.cleanup)
  return fixture
}

function makeJournal(id = "journal-1"): RestoreJournal {
  return {
    format: RESTORE_JOURNAL_FORMAT,
    schemaVersion: RESTORE_JOURNAL_SCHEMA_VERSION,
    id,
    phase: "staged",
    mode: "restore",
    stagingId: "staging-1",
    archiveSha256: "a".repeat(64),
    targetRevision: "target-revision",
    preRestoreRevision: "pre-revision",
    preRestoreBackupId: "backup-1",
    serverBaseRevision: "server-revision",
    browserBaseRevision: "browser-revision",
    expectedBrowserRevision: "expected-revision",
    createdAt: "2026-08-30T10:00:00.000Z",
    updatedAt: "2026-08-30T10:00:00.000Z",
  }
}

async function lockPath(options: Parameters<typeof acquireRestoreLock>[1]) {
  return join(await ensureCanvasBackupArea("journal", options), "restore.lock")
}

describe("acquiring the restore lock", () => {
  it("lets the first restore through and holds its journal", async () => {
    const { options } = await makeStore()
    await acquireRestoreLock(makeJournal(), options)

    expect(await readRestoreLockJournal(options)).toMatchObject({ id: "journal-1" })
  })

  it("refuses a second restore while one is still running", async () => {
    // This is the whole point of the lock: two restores writing the canvas at
    // once would interleave and leave it in neither state.
    const { options } = await makeStore()
    await acquireRestoreLock(makeJournal("journal-1"), options)

    await expect(
      acquireRestoreLock(makeJournal("journal-2"), options)
    ).rejects.toMatchObject({ code: "restore-locked", status: 423 })
  })

  it("refuses concurrent acquisitions rather than letting both win", async () => {
    // The lock is an exclusive create, so the race resolves in the filesystem
    // rather than in a check-then-write window.
    const { options } = await makeStore()
    const results = await Promise.allSettled([
      acquireRestoreLock(makeJournal("journal-a"), options),
      acquireRestoreLock(makeJournal("journal-b"), options),
    ])

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1)
  })

  it("rejects a journal id that could escape the backup directory", async () => {
    const { options } = await makeStore()
    for (const id of ["../escape", "a/b", "Journal-1", "", "-leading-dash"]) {
      await expect(
        acquireRestoreLock({ ...makeJournal(), id }, options)
      ).rejects.toBeInstanceOf(RestoreServiceError)
    }
  })
})

describe("reading the restore lock", () => {
  it("reports no lock when none was ever taken", async () => {
    const { options } = await makeStore()
    expect(await readRestoreLockJournal(options)).toBeNull()
  })

  it("refuses a lock file that is not valid JSON", async () => {
    const { options } = await makeStore()
    await acquireRestoreLock(makeJournal(), options)
    await writeFile(await lockPath(options), "{ not json", "utf8")

    await expect(readRestoreLockJournal(options)).rejects.toMatchObject({
      code: "restore-locked",
    })
  })

  it("refuses a lock carrying unexpected extra fields", async () => {
    // A lock is a safety interlock; anything it does not recognise is treated
    // as tampering rather than parsed leniently.
    const { options } = await makeStore()
    await acquireRestoreLock(makeJournal(), options)
    const path = await lockPath(options)
    const stored = JSON.parse(await readFile(path, "utf8"))
    await writeFile(path, JSON.stringify({ ...stored, injected: true }), "utf8")

    await expect(readRestoreLockJournal(options)).rejects.toMatchObject({
      code: "restore-locked",
    })
  })

  it("refuses a lock written by a future schema", async () => {
    const { options } = await makeStore()
    await acquireRestoreLock(makeJournal(), options)
    const path = await lockPath(options)
    const stored = JSON.parse(await readFile(path, "utf8"))
    await writeFile(path, JSON.stringify({ ...stored, schemaVersion: 99 }), "utf8")

    await expect(readRestoreLockJournal(options)).rejects.toMatchObject({
      code: "restore-locked",
    })
  })
})

describe("releasing the restore lock", () => {
  it("frees the lock for the next restore", async () => {
    const { options } = await makeStore()
    await acquireRestoreLock(makeJournal("journal-1"), options)
    await releaseRestoreLock("journal-1", options)

    expect(await readRestoreLockJournal(options)).toBeNull()
    await expect(acquireRestoreLock(makeJournal("journal-2"), options)).resolves.toBeUndefined()
  })

  it("never lets one restore release another's lock", async () => {
    // Otherwise a stale client could unlock a restore that is mid-flight.
    const { options } = await makeStore()
    await acquireRestoreLock(makeJournal("journal-1"), options)

    await expect(releaseRestoreLock("journal-2", options)).rejects.toMatchObject({
      code: "restore-locked",
    })
    expect(await readRestoreLockJournal(options)).toMatchObject({ id: "journal-1" })
  })

  it("is a no-op when there is nothing to release", async () => {
    // Release runs in cleanup paths that cannot know whether the lock survived.
    const { options } = await makeStore()
    await acquireRestoreLock(makeJournal(), options)
    await rm(await lockPath(options), { force: true })

    await expect(releaseRestoreLock("journal-1", options)).resolves.toBeUndefined()
  })
})
