import { readFile, readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { readCurrentCanvasState } from "./current-state"
import {
  cleanupExpiredRestoreStaging,
  commitCanvasRestore,
  previewCanvasRestore,
  readPendingCanvasRestore,
} from "./restore"
import {
  createPreRestoreBackup,
  makeRestoreFixture,
  tamperOneByte,
} from "./restore-test-fixtures"

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

describe("restore staging cleanup", () => {
  it("keeps active staging while cleaning only expired unrelated staging", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-cleanup-")
    cleanup.push(fixture.cleanup)
    const first = await previewCanvasRestore(
      {
        source: { kind: "upload", bytes: fixture.target.bytes },
        browserBaseRevision: fixture.current.revision,
      },
      fixture.options
    )
    await previewCanvasRestore(
      {
        source: { kind: "upload", bytes: fixture.target.bytes },
        browserBaseRevision: fixture.current.revision,
      },
      { ...fixture.options, restoreTokenTtlMs: 1 }
    )
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)
    const committed = await commitCanvasRestore(
      {
        token: first.token,
        serverBaseRevision: fixture.current.revision,
        browserBaseRevision: fixture.current.revision,
        preRestoreBackupId: preRestore.id,
      },
      fixture.options
    )
    fixture.clock.advance(2)

    const result = await cleanupExpiredRestoreStaging(fixture.options)

    expect(result.removed).toBe(1)
    expect((await readPendingCanvasRestore(fixture.options))?.id).toBe(committed.journal.id)
    expect(await readdir(join(fixture.options.dataRoot ?? "", "data", "staging")))
      .toEqual([committed.journal.stagingId])
  })

  it("detects staged archive tampering before any server commit", async () => {
    const fixture = await makeRestoreFixture("lhy-restore-stage-tamper-")
    cleanup.push(fixture.cleanup)
    const preview = await previewCanvasRestore(
      {
        source: { kind: "upload", bytes: fixture.target.bytes },
        browserBaseRevision: fixture.current.revision,
      },
      fixture.options
    )
    const stagingRoot = join(fixture.options.dataRoot ?? "", "data", "staging")
    const [stagingId] = await readdir(stagingRoot)
    const archivePath = join(stagingRoot, stagingId, "archive.zip")
    await writeFile(archivePath, tamperOneByte(await readFile(archivePath)))
    const preRestore = await createPreRestoreBackup(fixture.current.revision, fixture.options)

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
    ).rejects.toMatchObject({ code: "restore-token-invalid" })
    expect((await readCurrentCanvasState(fixture.options))?.revision).toBe(fixture.current.revision)
  })
})
