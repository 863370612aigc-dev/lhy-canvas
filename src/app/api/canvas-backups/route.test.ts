import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { inspectCanvasBackup } from "@/lib/canvas-backup/archive"

import {
  expectNoStore,
  jsonBody,
  jsonRequest,
  seedCurrentCanvas,
  type RouteFixture,
  useRouteDataRoot,
} from "./test-support"
import { MAX_SMALL_JSON_REQUEST_BYTES } from "./_shared"
import { GET as GET_ITEM } from "./[backupId]/route"
import { GET, POST } from "./route"

let fixture: RouteFixture | undefined

afterEach(async () => {
  vi.restoreAllMocks()
  delete process.env.LHY_CANVAS_API_KEY
  await fixture?.cleanup()
  fixture = undefined
})

describe("/api/canvas-backups collection and item", () => {
  it("creates, lists, summarizes, and downloads a verified backup round-trip", async () => {
    fixture = await useRouteDataRoot("lhy-backup-collection-")
    const state = await seedCurrentCanvas()

    const created = await POST(
      jsonRequest("http://localhost/api/canvas-backups", "POST", {
        reason: "manual",
        expectedRevision: state.revision,
      })
    )
    const createdBody = await jsonBody<{
      result: { outcome: string; backup: { id: string; sha256: string; fileName: string } }
    }>(created)
    expect(created.status).toBe(201)
    expectNoStore(created)
    expect(createdBody.result.outcome).toBe("created")

    const listed = await GET(new Request("http://localhost/api/canvas-backups?verify=true"))
    expect(listed.status).toBe(200)
    expectNoStore(listed)
    expect(await jsonBody(listed)).toMatchObject({
      backups: [{ id: createdBody.result.backup.id, integrity: "verified" }],
    })

    const context = { params: Promise.resolve({ backupId: createdBody.result.backup.id }) }
    const summary = await GET_ITEM(
      new Request(`http://localhost/api/canvas-backups/${createdBody.result.backup.id}`),
      context
    )
    expect(summary.status).toBe(200)
    expectNoStore(summary)
    expect(await jsonBody(summary)).toMatchObject({
      backup: { id: createdBody.result.backup.id, sha256: createdBody.result.backup.sha256 },
    })

    const download = await GET_ITEM(
      new Request(
        `http://localhost/api/canvas-backups/${createdBody.result.backup.id}?download=1`
      ),
      context
    )
    const bytes = new Uint8Array(await download.arrayBuffer())
    expect(download.status).toBe(200)
    expect(download.headers.get("content-type")).toBe("application/zip")
    expect(download.headers.get("content-disposition")).toMatch(
      /^attachment; filename="[^"]+"; filename\*=UTF-8''/
    )
    expect(download.headers.get("content-length")).toBe(String(bytes.length))
    expectNoStore(download)
    expect(inspectCanvasBackup(bytes).revision).toBe(state.revision)
  })

  it("returns exact missing/corrupt/id statuses without disclosing local paths", async () => {
    fixture = await useRouteDataRoot("lhy-backup-item-errors-")
    const state = await seedCurrentCanvas()
    const created = await POST(
      jsonRequest("http://localhost/api/canvas-backups", "POST", {
        reason: "manual",
        expectedRevision: state.revision,
      })
    )
    const createdBody = await jsonBody<{
      result: { backup: { id: string } }
    }>(created)
    const id = createdBody.result.backup.id
    const archivePath = join(fixture.dataRoot, "backups", "manual", `${id}.zip`)
    const bytes = await readFile(archivePath)
    bytes[Math.floor(bytes.length / 2)] ^= 1
    await writeFile(archivePath, bytes)

    const corrupt = await GET_ITEM(
      new Request(`http://localhost/api/canvas-backups/${id}?download=1`),
      { params: Promise.resolve({ backupId: id }) }
    )
    expect(corrupt.status).toBe(422)
    expect(await corrupt.text()).not.toContain(fixture.dataRoot)

    const missing = await GET_ITEM(
      new Request("http://localhost/api/canvas-backups/missing-id"),
      { params: Promise.resolve({ backupId: "missing-id" }) }
    )
    expect(missing.status).toBe(404)

    const malicious = await GET_ITEM(
      new Request("http://localhost/api/canvas-backups/escape"),
      { params: Promise.resolve({ backupId: "../escape\r\nX-Test: yes" }) }
    )
    expect(malicious.status).toBe(400)
    for (const response of [corrupt, missing, malicious]) expectNoStore(response)
  })

  it("strictly rejects path/root/URL fields and both malformed and oversized input", async () => {
    fixture = await useRouteDataRoot("lhy-backup-collection-invalid-")

    for (const body of [
      { reason: "manual", path: "C:\\secret" },
      { reason: "manual", root: "/private" },
      { reason: "manual", url: "https://example.invalid/a.zip" },
      { reason: "unknown" },
    ]) {
      const response = await POST(
        jsonRequest("http://localhost/api/canvas-backups", "POST", body)
      )
      expect(response.status).toBe(400)
      expectNoStore(response)
    }

    const oversized = await POST(
      new Request("http://localhost/api/canvas-backups", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(MAX_SMALL_JSON_REQUEST_BYTES + 1),
        },
        body: "{}",
      })
    )
    expect(oversized.status).toBe(413)
    expectNoStore(oversized)

    const malformed = await POST(
      new Request("http://localhost/api/canvas-backups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{",
      })
    )
    expect(malformed.status).toBe(400)
    expectNoStore(malformed)
  })

  it("does not read workspace, environment, or credential canaries", async () => {
    fixture = await useRouteDataRoot("lhy-backup-canary-")
    const canary = "TODO6_API_CREDENTIAL_CANARY"
    process.env.LHY_CANVAS_API_KEY = canary
    await writeFile(join(fixture.dataRoot, "workspace.json"), `${canary}-workspace`)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const state = await seedCurrentCanvas("canary-safe")

    const created = await POST(
      jsonRequest("http://localhost/api/canvas-backups", "POST", {
        reason: "manual",
        expectedRevision: state.revision,
      })
    )
    const createdText = await created.clone().text()
    const createdBody = await jsonBody<{
      result: { backup: { id: string } }
    }>(created)
    const download = await GET_ITEM(
      new Request(
        `http://localhost/api/canvas-backups/${createdBody.result.backup.id}?download=1`
      ),
      { params: Promise.resolve({ backupId: createdBody.result.backup.id }) }
    )
    const archive = Buffer.from(await download.arrayBuffer())

    expect(created.status).toBe(201)
    expect(createdText).not.toContain(canary)
    expect(archive.includes(Buffer.from(canary))).toBe(false)
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(canary)
  })
})

