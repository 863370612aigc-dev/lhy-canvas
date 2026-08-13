import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  getActivePreRestoreBackupIds,
  readPendingRestoreJournal,
  readRestoreJournal,
  startRestoreJournal,
  transitionRestoreJournal,
} from "./journal"
import { makeTemporaryStore } from "./store-test-fixtures"

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  vi.resetModules()
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

function journalInput() {
  return {
    id: "restore-00000000-0000-4000-8000-000000000001",
    stagingId: "a".repeat(64),
    archiveSha256: "b".repeat(64),
    targetRevision: "c".repeat(64),
    preRestoreRevision: "d".repeat(64),
    preRestoreBackupId: "backup_pre_restore_1",
    serverBaseRevision: "d".repeat(64),
    browserBaseRevision: "d".repeat(64),
    expectedBrowserRevision: "c".repeat(64),
  }
}

describe("persistent restore journal", () => {
  it("persists exact staged to server-committed to browser-imported to verified transitions", async () => {
    const fixture = await makeTemporaryStore("lhy-journal-transitions-")
    cleanup.push(fixture.cleanup)
    const options = {
      ...fixture.options,
      now: () => new Date("2026-08-12T10:00:00.000Z"),
    }

    const staged = await startRestoreJournal(journalInput(), options)
    expect(staged.phase).toBe("staged")
    const committed = await transitionRestoreJournal(
      {
        journalId: staged.id,
        expectedPhase: "staged",
        phase: "server-committed",
      },
      options
    )
    const imported = await transitionRestoreJournal(
      {
        journalId: staged.id,
        expectedPhase: "server-committed",
        phase: "browser-imported",
      },
      options
    )
    const verified = await transitionRestoreJournal(
      {
        journalId: staged.id,
        expectedPhase: "browser-imported",
        phase: "verified",
      },
      options
    )

    expect([committed.phase, imported.phase, verified.phase]).toEqual([
      "server-committed",
      "browser-imported",
      "verified",
    ])
    expect(await readPendingRestoreJournal(options)).toBeNull()
    expect((await readRestoreJournal(options))?.phase).toBe("verified")
  })

  it("survives a fresh module load and exposes only an explicit pending state", async () => {
    const fixture = await makeTemporaryStore("lhy-journal-restart-")
    cleanup.push(fixture.cleanup)
    await startRestoreJournal(journalInput(), fixture.options)

    vi.resetModules()
    const restarted = await import("./journal")
    const pending = await restarted.readPendingRestoreJournal(fixture.options)

    expect(pending).toMatchObject({
      phase: "staged",
      mode: "restore",
      targetRevision: "c".repeat(64),
      preRestoreRevision: "d".repeat(64),
    })
    expect(JSON.stringify(pending)).not.toContain(fixture.options.dataRoot)
  })

  it("rejects illegal phase jumps and competing active journals", async () => {
    const fixture = await makeTemporaryStore("lhy-journal-conflict-")
    cleanup.push(fixture.cleanup)
    const staged = await startRestoreJournal(journalInput(), fixture.options)

    await expect(
      transitionRestoreJournal(
        { journalId: staged.id, expectedPhase: "staged", phase: "verified" },
        fixture.options
      )
    ).rejects.toMatchObject({ code: "restore-state-conflict", status: 409 })
    await expect(
      startRestoreJournal(
        { ...journalInput(), id: "restore-00000000-0000-4000-8000-000000000002" },
        fixture.options
      )
    ).rejects.toMatchObject({ code: "restore-locked", status: 423 })
  })

  it("reports only the active pre-restore backup id to rotation", async () => {
    const fixture = await makeTemporaryStore("lhy-journal-active-backup-")
    cleanup.push(fixture.cleanup)
    const staged = await startRestoreJournal(journalInput(), fixture.options)

    expect([...(await getActivePreRestoreBackupIds(fixture.options))]).toEqual([
      staged.preRestoreBackupId,
    ])
    await transitionRestoreJournal(
      { journalId: staged.id, expectedPhase: "staged", phase: "server-committed" },
      fixture.options
    )
    await transitionRestoreJournal(
      {
        journalId: staged.id,
        expectedPhase: "server-committed",
        phase: "browser-imported",
      },
      fixture.options
    )
    await transitionRestoreJournal(
      { journalId: staged.id, expectedPhase: "browser-imported", phase: "verified" },
      fixture.options
    )
    expect([...(await getActivePreRestoreBackupIds(fixture.options))]).toEqual([])
  })

  it("rejects corrupt journal data with a sanitized error", async () => {
    const fixture = await makeTemporaryStore("lhy-journal-corrupt-")
    cleanup.push(fixture.cleanup)
    await startRestoreJournal(journalInput(), fixture.options)
    const path = join(fixture.options.dataRoot, "data", "journals", "active.json")
    const persisted = JSON.parse(await readFile(path, "utf8"))
    persisted.absolutePath = "C:\\private\\operator\\secret"
    await writeFile(path, JSON.stringify(persisted))

    await expect(readRestoreJournal(fixture.options)).rejects.toMatchObject({
      code: "restore-journal-corrupt",
      status: 422,
    })
    await expect(readRestoreJournal(fixture.options)).rejects.not.toThrow(
      fixture.options.dataRoot
    )
  })
})
