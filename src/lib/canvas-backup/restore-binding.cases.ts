import { afterEach, describe, expect, it } from "vitest"

import {
  commitCanvasRestore,
  markCanvasRestoreBrowserImported,
  previewCanvasRestore,
  readPendingCanvasRestore,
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

describe("restore token and revision binding", () => {
  it("binds the token to both preview base revisions", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-base-binding-")
    cleanup.push(fixture.cleanup)
    const preview = await previewCanvasRestore({
      source: { kind: "upload", bytes: fixture.target.bytes },
      browserBaseRevision: fixture.current.revision,
    }, fixture.options)
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)

    for (const changed of ["server", "browser"] as const) {
      await expect(commitCanvasRestore({
        token: preview.token,
        serverBaseRevision: changed === "server"
          ? "f".repeat(64)
          : fixture.current.revision,
        browserBaseRevision: changed === "browser"
          ? "f".repeat(64)
          : fixture.current.revision,
        preRestoreBackupId: preRestore.id,
      }, fixture.options)).rejects.toMatchObject({ code: "restore-token-invalid" })
    }
  })

  it("keeps the lock until both browser revision checks match exactly", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-exact-verify-")
    cleanup.push(fixture.cleanup)
    const preview = await previewCanvasRestore({
      source: { kind: "upload", bytes: fixture.target.bytes },
      browserBaseRevision: fixture.current.revision,
    }, fixture.options)
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    const committed = await commitCanvasRestore({
      token: preview.token,
      serverBaseRevision: fixture.current.revision,
      browserBaseRevision: fixture.current.revision,
      preRestoreBackupId: preRestore.id,
    }, fixture.options)
    const wrong = "f".repeat(64)

    await expect(markCanvasRestoreBrowserImported(
      { journalId: committed.journal.id, revision: wrong },
      fixture.options
    )).rejects.toMatchObject({ code: "restore-verification-mismatch" })
    expect((await readPendingCanvasRestore(fixture.options))?.phase).toBe("server-committed")
    await markCanvasRestoreBrowserImported(
      { journalId: committed.journal.id, revision: preview.targetRevision },
      fixture.options
    )
    await expect(verifyCanvasRestore(
      { journalId: committed.journal.id, revision: wrong },
      fixture.options
    )).rejects.toMatchObject({ code: "restore-verification-mismatch" })
    expect((await readPendingCanvasRestore(fixture.options))?.phase).toBe("browser-imported")
  })

  it("rejects a token reused after its completed restore releases the lock", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-reused-")
    cleanup.push(fixture.cleanup)
    const preview = await previewCanvasRestore({
      source: { kind: "upload", bytes: fixture.target.bytes },
      browserBaseRevision: fixture.current.revision,
    }, fixture.options)
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    const input = {
      token: preview.token,
      serverBaseRevision: fixture.current.revision,
      browserBaseRevision: fixture.current.revision,
      preRestoreBackupId: preRestore.id,
    }
    const committed = await commitCanvasRestore(input, fixture.options)
    await markCanvasRestoreBrowserImported(
      { journalId: committed.journal.id, revision: preview.targetRevision },
      fixture.options
    )
    await verifyCanvasRestore(
      { journalId: committed.journal.id, revision: preview.targetRevision },
      fixture.options
    )

    await expect(commitCanvasRestore(input, fixture.options)).rejects.toMatchObject({
      code: "restore-token-used",
    })
  })
})
