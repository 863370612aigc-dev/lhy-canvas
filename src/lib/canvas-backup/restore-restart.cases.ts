import { execFile } from "node:child_process"
import { resolve } from "node:path"
import { promisify } from "node:util"

import { afterEach, describe, expect, it } from "vitest"

import { readCurrentCanvasState } from "./current-state"
import {
  commitCanvasRestore,
  continueCanvasRestore,
  markCanvasRestoreBrowserImported,
  previewCanvasRestore,
  readPendingCanvasRestore,
  rollbackCanvasRestore,
  verifyCanvasRestore,
} from "./restore"
import {
  createPreRestoreBackup,
  makeRestoreFixture,
} from "./restore-test-fixtures"

const cleanup: Array<() => Promise<void>> = []
const execFileAsync = promisify(execFile)

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

describe("journaled canvas restore", () => {
  it("continues an interrupted staged journal after a simulated process restart", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-restart-")
    cleanup.push(fixture.cleanup)
    const preview = await previewCanvasRestore(
      {
        source: { kind: "upload", bytes: fixture.target.bytes },
        browserBaseRevision: fixture.current.revision,
      },
      fixture.options
    )
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    await expect(
      commitCanvasRestore(
        {
          token: preview.token,
          serverBaseRevision: fixture.current.revision,
          browserBaseRevision: fixture.current.revision,
          preRestoreBackupId: preRestore.id,
        },
        {
          ...fixture.options,
          afterRestoreJournalPhase: (phase) => {
            if (phase === "staged") throw new Error("simulated termination")
          },
        }
      )
    ).rejects.toThrow("simulated termination")

    const child = await execFileAsync(process.execPath, [
      resolve(process.cwd(), "src/lib/canvas-backup/fixtures/restore-restart-harness.mjs"),
      fixture.options.dataRoot ?? "",
    ], { cwd: process.cwd() })
    const childResult = JSON.parse(
      child.stdout.slice(child.stdout.lastIndexOf("LHY_RESTORE_RESTART_RESULT:") + 27).trim()
    )
    expect(childResult).toMatchObject({
      phase: "staged",
      mode: "restore",
      currentRevision: fixture.current.revision,
    })
    expect(child.stdout).not.toContain(fixture.options.dataRoot)
    const pending = await readPendingCanvasRestore(fixture.options)
    expect(pending?.phase).toBe("staged")
    const continued = await continueCanvasRestore(
      { journalId: pending?.id ?? "missing" },
      fixture.options
    )
    expect(continued.journal.phase).toBe("server-committed")
    expect(continued.revision).toBe(preview.targetRevision)
    await markCanvasRestoreBrowserImported(
      { journalId: continued.journal.id, revision: preview.targetRevision },
      fixture.options
    )
    expect((await verifyCanvasRestore(
      { journalId: continued.journal.id, revision: preview.targetRevision },
      fixture.options
    )).phase).toBe("verified")
  })

  it("reports and continues an interruption after the server-committed transition", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-server-interrupt-")
    cleanup.push(fixture.cleanup)
    const preview = await previewCanvasRestore(
      {
        source: { kind: "upload", bytes: fixture.target.bytes },
        browserBaseRevision: fixture.current.revision,
      },
      fixture.options
    )
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)

    await expect(
      commitCanvasRestore(
        {
          token: preview.token,
          serverBaseRevision: fixture.current.revision,
          browserBaseRevision: fixture.current.revision,
          preRestoreBackupId: preRestore.id,
        },
        {
          ...fixture.options,
          afterRestoreJournalPhase: (phase) => {
            if (phase === "server-committed") throw new Error("simulated termination")
          },
        }
      )
    ).rejects.toThrow("simulated termination")
    const pending = await readPendingCanvasRestore(fixture.options)
    expect(pending?.phase).toBe("server-committed")
    const continued = await continueCanvasRestore(
      { journalId: pending?.id ?? "missing" },
      fixture.options
    )
    expect(continued.revision).toBe(preview.targetRevision)
    await markCanvasRestoreBrowserImported(
      { journalId: continued.journal.id, revision: preview.targetRevision },
      fixture.options
    )
    expect((await verifyCanvasRestore(
      { journalId: continued.journal.id, revision: preview.targetRevision },
      fixture.options
    )).phase).toBe("verified")
  })

  it("reports and can roll back an interruption after browser-imported", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-browser-interrupt-")
    cleanup.push(fixture.cleanup)
    const preview = await previewCanvasRestore(
      {
        source: { kind: "upload", bytes: fixture.target.bytes },
        browserBaseRevision: fixture.current.revision,
      },
      fixture.options
    )
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    const committed = await commitCanvasRestore(
      {
        token: preview.token,
        serverBaseRevision: fixture.current.revision,
        browserBaseRevision: fixture.current.revision,
        preRestoreBackupId: preRestore.id,
      },
      fixture.options
    )

    await expect(
      markCanvasRestoreBrowserImported(
        { journalId: committed.journal.id, revision: preview.targetRevision },
        {
          ...fixture.options,
          afterRestoreJournalPhase: (phase) => {
            if (phase === "browser-imported") throw new Error("simulated termination")
          },
        }
      )
    ).rejects.toThrow("simulated termination")
    const pending = await readPendingCanvasRestore(fixture.options)
    expect(pending?.phase).toBe("browser-imported")
    const rollback = await rollbackCanvasRestore(
      { journalId: pending?.id ?? "missing" },
      fixture.options
    )
    expect(rollback).toMatchObject({
      revision: fixture.current.revision,
      journal: { phase: "server-committed", mode: "rollback" },
    })
    await markCanvasRestoreBrowserImported(
      { journalId: rollback.journal.id, revision: fixture.current.revision },
      fixture.options
    )
    expect(await verifyCanvasRestore(
      { journalId: rollback.journal.id, revision: fixture.current.revision },
      fixture.options
    )).toMatchObject({ phase: "verified", mode: "rollback" })
  })

  it("leaves complete-new and no pending lock after an interruption at verified", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-verified-interrupt-")
    cleanup.push(fixture.cleanup)
    const preview = await previewCanvasRestore(
      {
        source: { kind: "upload", bytes: fixture.target.bytes },
        browserBaseRevision: fixture.current.revision,
      },
      fixture.options
    )
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    const committed = await commitCanvasRestore(
      {
        token: preview.token,
        serverBaseRevision: fixture.current.revision,
        browserBaseRevision: fixture.current.revision,
        preRestoreBackupId: preRestore.id,
      },
      fixture.options
    )
    await markCanvasRestoreBrowserImported(
      { journalId: committed.journal.id, revision: preview.targetRevision },
      fixture.options
    )

    await expect(
      verifyCanvasRestore(
        { journalId: committed.journal.id, revision: preview.targetRevision },
        {
          ...fixture.options,
          afterRestoreJournalPhase: (phase) => {
            if (phase === "verified") throw new Error("simulated termination")
          },
        }
      )
    ).rejects.toThrow("simulated termination")
    expect(await readPendingCanvasRestore(fixture.options)).toBeNull()
    expect((await readCurrentCanvasState(fixture.options))?.revision).toBe(preview.targetRevision)
  })

})
