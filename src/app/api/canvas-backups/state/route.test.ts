import { afterEach, describe, expect, it, vi } from "vitest"

import {
  expectNoStore,
  jsonBody,
  jsonRequest,
  makeRouteCandidate,
  type RouteFixture,
  useRouteDataRoot,
} from "../test-support"
import { MAX_STATE_REQUEST_BYTES } from "../_shared"
import { GET, PUT } from "./route"

let fixture: RouteFixture | undefined

afterEach(async () => {
  vi.unstubAllGlobals()
  await fixture?.cleanup()
  fixture = undefined
})

describe("/api/canvas-backups/state", () => {
  it("compares untouched state, initializes it explicitly, and enforces CAS", async () => {
    fixture = await useRouteDataRoot("lhy-backup-state-route-")
    const candidateA = makeRouteCandidate("A")

    const empty = await GET(new Request("http://localhost/api/canvas-backups/state"))
    expect(empty.status).toBe(200)
    expectNoStore(empty)
    expect(await jsonBody(empty)).toEqual({ state: null, pendingRestore: null })

    const compared = await PUT(
      jsonRequest("http://localhost/api/canvas-backups/state", "PUT", {
        action: "compare",
        browser: candidateA,
      })
    )
    expect(compared.status).toBe(200)
    expectNoStore(compared)
    expect(await jsonBody(compared)).toMatchObject({
      comparison: { status: "browser-new", mutationsBlocked: true },
    })

    const unacknowledged = await PUT(
      jsonRequest("http://localhost/api/canvas-backups/state", "PUT", {
        action: "publish",
        browser: candidateA,
        baseRevision: null,
      })
    )
    expect(unacknowledged.status).toBe(409)
    expectNoStore(unacknowledged)

    const initialized = await PUT(
      jsonRequest("http://localhost/api/canvas-backups/state", "PUT", {
        action: "publish",
        browser: candidateA,
        baseRevision: null,
        acknowledgement: "browser-new",
      })
    )
    const initializedBody = await jsonBody<{ state: { revision: string } }>(initialized)
    expect(initialized.status).toBe(200)
    expect(initializedBody.state.revision).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(initializedBody)).not.toContain(fixture.dataRoot)

    const equal = await PUT(
      jsonRequest("http://localhost/api/canvas-backups/state", "PUT", {
        action: "compare",
        browser: candidateA,
      })
    )
    expect(await jsonBody(equal)).toMatchObject({ comparison: { status: "equal" } })

    const [first, second] = await Promise.all([
      PUT(
        jsonRequest("http://localhost/api/canvas-backups/state", "PUT", {
          action: "publish",
          browser: makeRouteCandidate("B"),
          baseRevision: initializedBody.state.revision,
        })
      ),
      PUT(
        jsonRequest("http://localhost/api/canvas-backups/state", "PUT", {
          action: "publish",
          browser: makeRouteCandidate("C"),
          baseRevision: initializedBody.state.revision,
        })
      ),
    ])
    expect([first.status, second.status].sort()).toEqual([200, 409])
    expectNoStore(first)
    expectNoStore(second)
  })

  it("strictly rejects forbidden fields, remote media, and oversized requests", async () => {
    fixture = await useRouteDataRoot("lhy-backup-state-adversarial-")
    const candidate = makeRouteCandidate("remote")
    const remoteAsset = candidate.canvas.records.find((record) => record.id === "asset:parent")
    ;(remoteAsset?.props as { src: string }).src = "https://example.invalid/secret.png"
    candidate.versions[1].src = "https://example.invalid/secret.png"
    const fetchSpy = vi.fn(() => {
      throw new Error("network must not be called")
    })
    vi.stubGlobal("fetch", fetchSpy)

    const extraField = await PUT(
      jsonRequest("http://localhost/api/canvas-backups/state", "PUT", {
        action: "compare",
        browser: null,
        path: "C:\\private\\canvas.tldr",
      })
    )
    expect(extraField.status).toBe(400)

    const remote = await PUT(
      jsonRequest("http://localhost/api/canvas-backups/state", "PUT", {
        action: "compare",
        browser: candidate,
      })
    )
    expect(remote.status).toBe(400)
    expect(fetchSpy).not.toHaveBeenCalled()

    const remoteBlobMap = await PUT(
      jsonRequest("http://localhost/api/canvas-backups/state", "PUT", {
        action: "compare",
        browser: {
          ...makeRouteCandidate("blob"),
          browserOwnedAssets: [
            {
              url: "https://example.invalid/blob",
              mimeType: "image/png",
              bytesBase64: "eA==",
            },
          ],
        },
      })
    )
    expect(remoteBlobMap.status).toBe(400)

    const oversized = await PUT(
      new Request("http://localhost/api/canvas-backups/state", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "content-length": String(MAX_STATE_REQUEST_BYTES + 1),
        },
        body: "{}",
      })
    )
    expect(oversized.status).toBe(413)
    for (const response of [extraField, remote, remoteBlobMap, oversized]) {
      expectNoStore(response)
      expect(await response.clone().text()).not.toContain(fixture.dataRoot)
    }
  })

  it("sanitizes local-root failures as a generic 500", async () => {
    fixture = await useRouteDataRoot("lhy-backup-state-io-")
    process.env.LHY_CANVAS_DATA_DIR = process.cwd()

    const response = await GET(new Request("http://localhost/api/canvas-backups/state"))
    const text = await response.text()

    expect(response.status).toBe(500)
    expectNoStore(response)
    expect(text).toContain("internal-error")
    expect(text).not.toContain(process.cwd())
  })
})
