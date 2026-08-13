import { access, readFile, readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import {
  asArrayBuffer,
  buildRouteArchive,
  expectNoStore,
  jsonBody,
  jsonRequest,
  seedCurrentCanvas,
  type RouteFixture,
  useRouteDataRoot,
} from "../test-support"
import { MAX_PREVIEW_REQUEST_BYTES } from "../_shared"
import { POST as CREATE_BACKUP } from "../route"
import { POST } from "./route"

let fixture: RouteFixture | undefined

afterEach(async () => {
  await fixture?.cleanup()
  fixture = undefined
})

async function uploadRequest(bytes: Uint8Array, name = "canvas-backup.zip", extra?: [string, string]) {
  const form = new FormData()
  form.set("archive", new File([asArrayBuffer(bytes)], name, { type: "application/zip" }))
  form.set("browserBaseRevision", (await seedRevision()))
  if (extra) form.set(extra[0], extra[1])
  return new Request("http://localhost/api/canvas-backups/preview", {
    method: "POST",
    body: form,
  })
}

let cachedRevision = ""
async function seedRevision() {
  if (!cachedRevision) cachedRevision = (await seedCurrentCanvas()).revision
  return cachedRevision
}

describe("POST /api/canvas-backups/preview", () => {
  afterEach(() => {
    cachedRevision = ""
  })

  it("previews both a stored id and a multipart ZIP without live writes", async () => {
    fixture = await useRouteDataRoot("lhy-backup-preview-")
    const revision = await seedRevision()
    const created = await CREATE_BACKUP(
      jsonRequest("http://localhost/api/canvas-backups", "POST", {
        reason: "manual",
        expectedRevision: revision,
      })
    )
    const createdBody = await jsonBody<{
      result: { backup: { id: string } }
    }>(created)

    const stored = await POST(
      jsonRequest("http://localhost/api/canvas-backups/preview", "POST", {
        source: "stored",
        backupId: createdBody.result.backup.id,
        browserBaseRevision: revision,
      })
    )
    const storedBody = await jsonBody<{ preview: { targetRevision: string; token: string } }>(stored)
    expect(stored.status).toBe(200)
    expect(storedBody.preview.targetRevision).toBe(revision)
    expect(storedBody.preview.token).toMatch(/^[A-Za-z0-9_-]{40,}$/)
    expectNoStore(stored)

    const target = await buildRouteArchive("B")
    const uploaded = await POST(await uploadRequest(target.bytes))
    const uploadedBody = await jsonBody<{
      preview: { targetRevision: string; imageCount: number; videoCount: number }
    }>(uploaded)
    expect(uploaded.status).toBe(200)
    expect(uploadedBody.preview.targetRevision).toBe(target.manifest.revision)
    expect(uploadedBody.preview.imageCount).toBeGreaterThan(0)
    expect(uploadedBody.preview.videoCount).toBeGreaterThan(0)
    expectNoStore(uploaded)
  })

  it("maps missing/corrupt/non-ZIP and malicious multipart fields to exact statuses", async () => {
    fixture = await useRouteDataRoot("lhy-backup-preview-errors-")
    const revision = await seedRevision()

    const missing = await POST(
      jsonRequest("http://localhost/api/canvas-backups/preview", "POST", {
        source: "stored",
        backupId: "missing-backup",
        browserBaseRevision: revision,
      })
    )
    expect(missing.status).toBe(404)

    const nonZip = await POST(await uploadRequest(new TextEncoder().encode("not a zip")))
    expect(nonZip.status).toBe(422)

    const target = await buildRouteArchive("corrupt")
    const corrupt = target.bytes.slice()
    corrupt[Math.floor(corrupt.length / 2)] ^= 1
    const corrupted = await POST(await uploadRequest(corrupt))
    expect(corrupted.status).toBe(422)

    const maliciousName = await POST(await uploadRequest(target.bytes, "../escape.zip"))
    expect(maliciousName.status).toBe(400)

    const extraPath = await POST(
      await uploadRequest(target.bytes, "safe.zip", ["path", "C:\\private\\secret.zip"])
    )
    expect(extraPath.status).toBe(400)
    for (const response of [missing, nonZip, corrupted, maliciousName, extraPath]) {
      expectNoStore(response)
      expect(await response.clone().text()).not.toContain(fixture.dataRoot)
    }
  })

  it("preserves the case-sensitive multipart boundary used by curl", async () => {
    fixture = await useRouteDataRoot("lhy-backup-preview-curl-boundary-")
    const revision = await seedRevision()
    const boundary = "------------------------CurlUPPERcase123"
    const body = Buffer.from(
      `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="archive"; filename="not-a-zip.zip"\r\n` +
        `Content-Type: application/zip\r\n\r\n` +
        `not a zip\r\n` +
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="browserBaseRevision"\r\n\r\n` +
        `${revision}\r\n` +
        `--${boundary}--\r\n`,
      "utf8"
    )

    const response = await POST(
      new Request("http://localhost/api/canvas-backups/preview", {
        method: "POST",
        headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
        body,
      })
    )

    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({
      error: { code: "restore-archive-invalid" },
    })
  })

  it("rejects declared oversize and unsupported request content types", async () => {
    fixture = await useRouteDataRoot("lhy-backup-preview-limits-")
    const oversized = await POST(
      new Request("http://localhost/api/canvas-backups/preview", {
        method: "POST",
        headers: {
          "content-type": "multipart/form-data; boundary=x",
          "content-length": String(MAX_PREVIEW_REQUEST_BYTES + 1),
        },
        body: "--x--\r\n",
      })
    )
    expect(oversized.status).toBe(413)

    const directZip = await POST(
      new Request("http://localhost/api/canvas-backups/preview", {
        method: "POST",
        headers: { "content-type": "application/zip" },
        body: "not accepted directly",
      })
    )
    expect(directZip.status).toBe(400)
    expectNoStore(oversized)
    expectNoStore(directZip)
  })

  it("cleans expired unreferenced staging at the next request boundary", async () => {
    fixture = await useRouteDataRoot("lhy-backup-preview-cleanup-")
    const target = await buildRouteArchive("cleanup")
    const first = await POST(await uploadRequest(target.bytes))
    expect(first.status).toBe(200)
    const stagingRoot = join(fixture.dataRoot, "data", "staging")
    const [stagingId] = await readdir(stagingRoot)
    const recordPath = join(stagingRoot, stagingId, "staging.json")
    const record = JSON.parse(await readFile(recordPath, "utf8")) as Record<string, unknown>
    record.expiresAt = "2000-01-01T00:00:00.000Z"
    await writeFile(recordPath, JSON.stringify(record))

    const second = await POST(await uploadRequest(target.bytes))

    expect(second.status).toBe(200)
    await expect(access(join(stagingRoot, stagingId))).rejects.toMatchObject({ code: "ENOENT" })
  })
})
