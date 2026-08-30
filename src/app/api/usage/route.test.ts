import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { createUsageRecord } from "@/lib/canvas/usage-record"
import { getUserDataAreaPath } from "@/lib/canvas/user-data-root"
import { appendUsageRecord } from "@/lib/server/usage-ledger"

import { DELETE, GET } from "./route"

const roots: string[] = []

async function useRoot() {
  const dataRoot = await mkdtemp(join(tmpdir(), "lhy-usage-route-"))
  roots.push(dataRoot)
  process.env.LHY_CANVAS_DATA_DIR = dataRoot
  return dataRoot
}

afterEach(async () => {
  delete process.env.LHY_CANVAS_DATA_DIR
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe("usage route", () => {
  it("answers with an empty ledger before anything has been generated", async () => {
    await useRoot()
    const response = await GET(new Request("http://localhost/api/usage"))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ records: [] })
  })

  it("returns the raw lines, so the browser can bucket them in its own calendar", async () => {
    const dataRoot = await useRoot()
    const record = createUsageRecord({
      modality: "image",
      outcome: "succeeded",
      model: "gemini-3-pro-image",
    })
    await appendUsageRecord(record, { dataRoot })

    const payload = (await (await GET(new Request("http://localhost/api/usage"))).json()) as {
      records: unknown[]
    }
    expect(payload.records).toEqual([record])
  })

  it("defaults to two months when the parameter is absent", async () => {
    // `Number(null)` is 0 and finite, so a plain isFinite check would clamp the
    // default to one month and make the trend strip stop at the 1st.
    const dataRoot = await useRoot()
    const now = new Date()
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15))
    await appendUsageRecord(
      createUsageRecord({ modality: "image", outcome: "succeeded", at: lastMonth }),
      { dataRoot }
    )

    const payload = (await (await GET(new Request("http://localhost/api/usage"))).json()) as {
      records: unknown[]
    }

    expect(payload.records).toHaveLength(1)
  })

  it("bounds how far back a caller may ask", async () => {
    // An unbounded `months` would let one request read every file in the
    // directory, which is unbounded work for a page that shows two weeks.
    await useRoot()
    for (const months of ["999", "-4", "not-a-number"]) {
      const response = await GET(new Request(`http://localhost/api/usage?months=${months}`))
      expect(response.status).toBe(200)
    }
  })

  it("clears the ledger on request", async () => {
    const dataRoot = await useRoot()
    await appendUsageRecord(
      createUsageRecord({ modality: "image", outcome: "succeeded" }),
      { dataRoot }
    )

    const response = await DELETE(
      new Request("http://localhost/api/usage", { method: "DELETE" })
    )

    expect(response.status).toBe(200)
    await expect(readdir(getUserDataAreaPath("usage", { dataRoot }))).rejects.toThrow()
    expect(
      ((await (await GET(new Request("http://localhost/api/usage"))).json()) as { records: [] })
        .records
    ).toEqual([])
  })

  it("refuses a clear that came from another origin", async () => {
    // The app answers on localhost, so any page open in the same browser can
    // reach it; without this check one of them could wipe the ledger.
    await useRoot()
    const response = await DELETE(
      new Request("http://localhost/api/usage", {
        method: "DELETE",
        headers: { origin: "https://example.com" },
      })
    )
    expect(response.status).toBe(403)
  })

  it("clears an empty ledger without failing", async () => {
    await useRoot()
    const response = await DELETE(
      new Request("http://localhost/api/usage", { method: "DELETE" })
    )
    expect(await response.json()).toEqual({ cleared: true })
  })
})
