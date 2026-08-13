import { access } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { readCurrentCanvasState } from "./current-state"
import {
  cleanupExpiredRestoreStaging,
  commitCanvasRestore,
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

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

describe("journaled canvas restore", () => {
  it("requires a verified safety backup for a divergent browser revision", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-browser-conflict-")
    cleanup.push(fixture.cleanup)
    const divergent = "f".repeat(64)

    await expect(
      previewCanvasRestore(
        {
          source: { kind: "upload", bytes: fixture.target.bytes },
          browserBaseRevision: divergent,
        },
        fixture.options
      )
    ).rejects.toMatchObject({ code: "browser-base-not-preserved", status: 409 })
  })

  it("commits with CAS and an exact pre-restore backup, then verifies the browser revision", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-happy-")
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
    expect(committed.journal.phase).toBe("server-committed")
    expect((await readCurrentCanvasState(fixture.options))?.revision).toBe(preview.targetRevision)

    const imported = await markCanvasRestoreBrowserImported(
      { journalId: committed.journal.id, revision: preview.targetRevision },
      fixture.options
    )
    expect(imported.phase).toBe("browser-imported")
    await expect(
      access(join(fixture.options.dataRoot ?? "", "data", "journals", "restore.lock"))
    ).resolves.toBeUndefined()
    const verified = await verifyCanvasRestore(
      { journalId: committed.journal.id, revision: preview.targetRevision },
      fixture.options
    )
    expect(verified.phase).toBe("verified")
    await expect(
      access(join(fixture.options.dataRoot ?? "", "data", "journals", "restore.lock"))
    ).rejects.toMatchObject({ code: "ENOENT" })
    expect(await readPendingCanvasRestore(fixture.options)).toBeNull()
  })

  it("rejects stale, reused, and tampered tokens plus a second restore writer", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-token-")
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
          token: `${preview.token.slice(0, -1)}x`,
          serverBaseRevision: fixture.current.revision,
          browserBaseRevision: fixture.current.revision,
          preRestoreBackupId: preRestore.id,
        },
        fixture.options
      )
    ).rejects.toMatchObject({ code: "restore-token-invalid" })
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
      commitCanvasRestore(
        {
          token: preview.token,
          serverBaseRevision: fixture.current.revision,
          browserBaseRevision: fixture.current.revision,
          preRestoreBackupId: preRestore.id,
        },
        fixture.options
      )
    ).rejects.toMatchObject({ code: "restore-locked", status: 423 })
    expect((await readPendingCanvasRestore(fixture.options))?.id).toBe(committed.journal.id)
  })

  it("rejects an expired token and cleans only its expired staging directory", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-expired-")
    cleanup.push(fixture.cleanup)
    const preview = await previewCanvasRestore(
      {
        source: { kind: "upload", bytes: fixture.target.bytes },
        browserBaseRevision: fixture.current.revision,
      },
      fixture.options
    )
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    fixture.clock.advance(60_001)

    await expect(
      commitCanvasRestore(
        {
          token: preview.token,
          serverBaseRevision: fixture.current.revision,
          browserBaseRevision: fixture.current.revision,
          preRestoreBackupId: preRestore.id,
        },
        fixture.options
      )
    ).rejects.toMatchObject({ code: "restore-token-expired" })
    expect(await cleanupExpiredRestoreStaging(fixture.options)).toEqual({ removed: 1 })
  })

  it("rolls back to the exact pre-restore revision only after browser verification", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-rollback-")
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

    const rollback = await rollbackCanvasRestore(
      { journalId: committed.journal.id },
      fixture.options
    )
    expect(rollback.revision).toBe(fixture.current.revision)
    expect((await readCurrentCanvasState(fixture.options))?.revision).toBe(preview.targetRevision)
    await markCanvasRestoreBrowserImported(
      { journalId: committed.journal.id, revision: fixture.current.revision },
      fixture.options
    )
    await verifyCanvasRestore(
      { journalId: committed.journal.id, revision: fixture.current.revision },
      fixture.options
    )
    expect((await readCurrentCanvasState(fixture.options))?.revision).toBe(fixture.current.revision)
  })

  it("can begin rollback after the target browser import was journaled", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-late-rollback-")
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

    const rollback = await rollbackCanvasRestore(
      { journalId: committed.journal.id },
      fixture.options
    )

    expect(rollback.journal).toMatchObject({ phase: "server-committed", mode: "rollback" })
    expect(rollback.revision).toBe(fixture.current.revision)
  })
})

