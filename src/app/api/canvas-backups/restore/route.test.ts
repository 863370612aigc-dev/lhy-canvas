import { access, readFile, readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import {
  asArrayBuffer,
  buildRouteArchive,
  expectNoStore,
  jsonBody,
  jsonRequest,
  makeRouteCandidate,
  seedCurrentCanvas,
  type RouteFixture,
  useRouteDataRoot,
} from "../test-support"
import { POST as CREATE_BACKUP } from "../route"
import { POST as PREVIEW } from "../preview/route"
import { PUT as PUT_STATE } from "../state/route"
import { GET, POST } from "./route"

let fixture: RouteFixture | undefined

afterEach(async () => {
  await fixture?.cleanup()
  fixture = undefined
})

async function prepareRestore(label = "B") {
  const current = await seedCurrentCanvas("A")
  const target = await buildRouteArchive(label)
  const form = new FormData()
  form.set("archive", new File([asArrayBuffer(target.bytes)], `${label}.zip`, { type: "application/zip" }))
  form.set("browserBaseRevision", current.revision)
  const previewResponse = await PREVIEW(
    new Request("http://localhost/api/canvas-backups/preview", {
      method: "POST",
      body: form,
    })
  )
  const preview = await jsonBody<{
    preview: { token: string; targetRevision: string; serverBaseRevision: string; browserBaseRevision: string }
  }>(previewResponse)
  const safetyResponse = await CREATE_BACKUP(
    jsonRequest("http://localhost/api/canvas-backups", "POST", {
      reason: "pre-restore",
      expectedRevision: current.revision,
    })
  )
  const safety = await jsonBody<{ result: { backup: { id: string } } }>(safetyResponse)
  return { current, target, preview: preview.preview, safetyId: safety.result.backup.id }
}

async function commitPrepared(prepared: Awaited<ReturnType<typeof prepareRestore>>) {
  return POST(
    jsonRequest("http://localhost/api/canvas-backups/restore", "POST", {
      action: "commit",
      token: prepared.preview.token,
      serverBaseRevision: prepared.preview.serverBaseRevision,
      browserBaseRevision: prepared.preview.browserBaseRevision,
      preRestoreBackupId: prepared.safetyId,
    })
  )
}

describe("/api/canvas-backups/restore", () => {
  it("commits, reports, continues, imports, verifies, and rejects token reuse", async () => {
    fixture = await useRouteDataRoot("lhy-backup-restore-")
    const prepared = await prepareRestore()

    const before = await GET(new Request("http://localhost/api/canvas-backups/restore"))
    expect(before.status).toBe(200)
    expect(await jsonBody(before)).toEqual({ pending: null })

    const committed = await commitPrepared(prepared)
    const committedBody = await jsonBody<{
      restore: { journal: { id: string; phase: string }; revision: string }
    }>(committed)
    expect(committed.status).toBe(200)
    expect(committedBody.restore.journal.phase).toBe("server-committed")
    expect(committedBody.restore.revision).toBe(prepared.target.manifest.revision)

    const pending = await GET(new Request("http://localhost/api/canvas-backups/restore"))
    expect(await jsonBody(pending)).toMatchObject({
      pending: { id: committedBody.restore.journal.id, phase: "server-committed" },
    })

    const continued = await POST(
      jsonRequest("http://localhost/api/canvas-backups/restore", "POST", {
        action: "continue",
        journalId: committedBody.restore.journal.id,
      })
    )
    expect(continued.status).toBe(200)
    expect(await jsonBody(continued)).toMatchObject({
      restore: { revision: prepared.target.manifest.revision },
    })

    const blockedState = await PUT_STATE(
      jsonRequest("http://localhost/api/canvas-backups/state", "PUT", {
        action: "publish",
        browser: makeRouteCandidate("blocked"),
        baseRevision: prepared.target.manifest.revision,
      })
    )
    const blockedBackup = await CREATE_BACKUP(
      jsonRequest("http://localhost/api/canvas-backups", "POST", {
        reason: "automatic",
        expectedRevision: prepared.target.manifest.revision,
      })
    )
    expect(blockedState.status).toBe(423)
    expect(blockedBackup.status).toBe(423)

    const wrongImport = await POST(
      jsonRequest("http://localhost/api/canvas-backups/restore", "POST", {
        action: "browser-imported",
        journalId: committedBody.restore.journal.id,
        revision: "0".repeat(64),
      })
    )
    expect(wrongImport.status).toBe(409)

    const imported = await POST(
      jsonRequest("http://localhost/api/canvas-backups/restore", "POST", {
        action: "browser-imported",
        journalId: committedBody.restore.journal.id,
        revision: prepared.target.manifest.revision,
      })
    )
    expect(await jsonBody(imported)).toMatchObject({ journal: { phase: "browser-imported" } })

    const verified = await POST(
      jsonRequest("http://localhost/api/canvas-backups/restore", "POST", {
        action: "verify",
        journalId: committedBody.restore.journal.id,
        revision: prepared.target.manifest.revision,
      })
    )
    expect(verified.status).toBe(200)
    expect(await jsonBody(verified)).toMatchObject({ journal: { phase: "verified" } })
    expect(await jsonBody(await GET(new Request("http://localhost/api/canvas-backups/restore")))).toEqual({ pending: null })

    const reused = await commitPrepared(prepared)
    expect(reused.status).toBe(409)
    for (const response of [before, committed, pending, continued, blockedState, blockedBackup, wrongImport, imported, verified, reused]) {
      expectNoStore(response)
    }
  }, 15_000)

  it("rolls back to the exact pre-restore revision after browser verification", async () => {
    fixture = await useRouteDataRoot("lhy-backup-rollback-")
    const prepared = await prepareRestore("rollback-target")
    const committed = await commitPrepared(prepared)
    const committedBody = await jsonBody<{
      restore: { journal: { id: string } }
    }>(committed)

    const rollback = await POST(
      jsonRequest("http://localhost/api/canvas-backups/restore", "POST", {
        action: "rollback",
        journalId: committedBody.restore.journal.id,
      })
    )
    const rollbackBody = await jsonBody<{
      restore: { journal: { mode: string; phase: string }; revision: string }
    }>(rollback)
    expect(rollbackBody.restore).toMatchObject({
      journal: { mode: "rollback", phase: "server-committed" },
      revision: prepared.current.revision,
    })

    const imported = await POST(
      jsonRequest("http://localhost/api/canvas-backups/restore", "POST", {
        action: "browser-imported",
        journalId: committedBody.restore.journal.id,
        revision: prepared.current.revision,
      })
    )
    expect(imported.status).toBe(200)
    const verified = await POST(
      jsonRequest("http://localhost/api/canvas-backups/restore", "POST", {
        action: "verify",
        journalId: committedBody.restore.journal.id,
        revision: prepared.current.revision,
      })
    )
    expect(verified.status).toBe(200)

    const state = await (await import("@/lib/canvas-backup/current-state")).readCurrentCanvasState()
    expect(state?.revision).toBe(prepared.current.revision)
  })

  it("preserves active staging while request-boundary cleanup removes only stale unrelated staging", async () => {
    fixture = await useRouteDataRoot("lhy-backup-active-staging-")
    const prepared = await prepareRestore("active")
    const committed = await commitPrepared(prepared)
    expect(committed.status).toBe(200)
    const stagingRoot = join(fixture.dataRoot, "data", "staging")
    const [activeId] = await readdir(stagingRoot)
    const recordPath = join(stagingRoot, activeId, "staging.json")
    const record = JSON.parse(await readFile(recordPath, "utf8")) as Record<string, unknown>
    record.expiresAt = "2000-01-01T00:00:00.000Z"
    await writeFile(recordPath, JSON.stringify(record))

    const pending = await GET(new Request("http://localhost/api/canvas-backups/restore"))

    expect(pending.status).toBe(200)
    await expect(access(join(stagingRoot, activeId))).resolves.toBeUndefined()
  })

  it("strictly maps malformed, missing journal, and competing restore requests", async () => {
    fixture = await useRouteDataRoot("lhy-backup-restore-errors-")
    const malformed = await POST(
      jsonRequest("http://localhost/api/canvas-backups/restore", "POST", {
        action: "continue",
        journalId: "restore_missing",
        path: "C:\\private",
      })
    )
    expect(malformed.status).toBe(400)

    const missing = await POST(
      jsonRequest("http://localhost/api/canvas-backups/restore", "POST", {
        action: "continue",
        journalId: "restore_missing",
      })
    )
    expect(missing.status).toBe(404)

    const first = await prepareRestore("first")
    const secondArchive = await buildRouteArchive("second")
    const secondForm = new FormData()
    secondForm.set(
      "archive",
      new File([asArrayBuffer(secondArchive.bytes)], "second.zip", { type: "application/zip" })
    )
    secondForm.set("browserBaseRevision", first.current.revision)
    const secondPreviewResponse = await PREVIEW(
      new Request("http://localhost/api/canvas-backups/preview", { method: "POST", body: secondForm })
    )
    const secondPreview = await jsonBody<{ preview: { token: string; serverBaseRevision: string; browserBaseRevision: string } }>(secondPreviewResponse)
    expect((await commitPrepared(first)).status).toBe(200)
    const competing = await POST(
      jsonRequest("http://localhost/api/canvas-backups/restore", "POST", {
        action: "commit",
        token: secondPreview.preview.token,
        serverBaseRevision: secondPreview.preview.serverBaseRevision,
        browserBaseRevision: secondPreview.preview.browserBaseRevision,
        preRestoreBackupId: first.safetyId,
      })
    )
    expect(competing.status).toBe(423)
    for (const response of [malformed, missing, competing]) expectNoStore(response)
  })
})
