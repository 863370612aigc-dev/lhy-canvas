import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { createUsageRecord } from "@/lib/canvas/usage-record"
import { getUserDataAreaPath } from "@/lib/canvas/user-data-root"
import {
  appendUsageRecord,
  pruneUsageLedger,
  readUsageRecords,
} from "./usage-ledger"

const roots: string[] = []

async function newRoot() {
  const dataRoot = await mkdtemp(join(tmpdir(), "lhy-usage-ledger-"))
  roots.push(dataRoot)
  return dataRoot
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe("appending to the ledger", () => {
  it("writes one line per record and reads them back in order", async () => {
    const dataRoot = await newRoot()
    const first = createUsageRecord({
      modality: "image",
      outcome: "succeeded",
      model: "a",
      at: new Date("2026-03-01T00:00:00.000Z"),
    })
    const second = createUsageRecord({
      modality: "video",
      outcome: "failed",
      model: "b",
      quantity: 6,
      at: new Date("2026-03-02T00:00:00.000Z"),
    })

    expect(await appendUsageRecord(second, { dataRoot })).toBe(true)
    expect(await appendUsageRecord(first, { dataRoot })).toBe(true)

    expect(
      await readUsageRecords({ dataRoot, now: new Date("2026-03-15T00:00:00.000Z") })
    ).toEqual([first, second])
  })

  it("shards by month so one file never grows without bound", async () => {
    const dataRoot = await newRoot()
    await appendUsageRecord(
      createUsageRecord({ modality: "image", outcome: "succeeded", at: new Date("2026-03-01T00:00:00.000Z") }),
      { dataRoot }
    )
    await appendUsageRecord(
      createUsageRecord({ modality: "image", outcome: "succeeded", at: new Date("2026-02-01T00:00:00.000Z") }),
      { dataRoot }
    )
    expect((await readdir(getUserDataAreaPath("usage", { dataRoot }))).sort()).toEqual([
      "2026-02.ndjson",
      "2026-03.ndjson",
    ])
  })

  it("reads across the month boundary, so the 1st still shows recent history", async () => {
    const dataRoot = await newRoot()
    await appendUsageRecord(
      createUsageRecord({ modality: "image", outcome: "succeeded", at: new Date("2026-02-27T00:00:00.000Z") }),
      { dataRoot }
    )
    const records = await readUsageRecords({
      dataRoot,
      now: new Date("2026-03-01T09:00:00.000Z"),
    })
    expect(records).toHaveLength(1)
  })

  it("never throws at the caller when the ledger cannot be written", async () => {
    // A successful generation must not be reported as a failure because a log
    // line could not be stored.
    const dataRoot = await newRoot()
    await rm(dataRoot, { recursive: true, force: true })
    await writeFile(dataRoot, "not a directory", "utf8")

    await expect(
      appendUsageRecord(createUsageRecord({ modality: "image", outcome: "succeeded" }), {
        dataRoot,
      })
    ).resolves.toBe(false)
  })
})

describe("reading a damaged ledger", () => {
  it("loses only the torn line", async () => {
    const dataRoot = await newRoot()
    const good = createUsageRecord({
      modality: "image",
      outcome: "succeeded",
      model: "kept",
      at: new Date("2026-03-01T00:00:00.000Z"),
    })
    await appendUsageRecord(good, { dataRoot })
    const file = join(getUserDataAreaPath("usage", { dataRoot }), "2026-03.ndjson")
    await writeFile(file, `${await readFile(file, "utf8")}{"at":"2026-03-02T00:00`, "utf8")

    const records = await readUsageRecords({ dataRoot, now: new Date("2026-03-15T00:00:00.000Z") })
    expect(records).toEqual([good])
  })

  it("returns nothing rather than failing when no ledger exists yet", async () => {
    const dataRoot = await newRoot()
    expect(await readUsageRecords({ dataRoot })).toEqual([])
  })
})

describe("retention", () => {
  it("deletes month files past the window and keeps the recent ones", async () => {
    const dataRoot = await newRoot()
    for (const at of ["2024-01-05", "2026-01-05", "2026-03-05"]) {
      await appendUsageRecord(
        createUsageRecord({
          modality: "image",
          outcome: "succeeded",
          at: new Date(`${at}T00:00:00.000Z`),
        }),
        { dataRoot }
      )
    }

    const removed = await pruneUsageLedger({ dataRoot, now: new Date("2026-03-15T00:00:00.000Z") })

    expect(removed).toBe(1)
    expect((await readdir(getUserDataAreaPath("usage", { dataRoot }))).sort()).toEqual([
      "2026-01.ndjson",
      "2026-03.ndjson",
    ])
  })

  it("leaves alone anything that is not a month file", async () => {
    // The ledger lives inside the user's data root; a cleanup that removes
    // what it does not recognise is how unrelated data disappears.
    const dataRoot = await newRoot()
    await appendUsageRecord(
      createUsageRecord({ modality: "image", outcome: "succeeded", at: new Date("2026-03-05T00:00:00.000Z") }),
      { dataRoot }
    )
    const directory = getUserDataAreaPath("usage", { dataRoot })
    await writeFile(join(directory, "notes.txt"), "keep me", "utf8")

    await pruneUsageLedger({ dataRoot, now: new Date("2030-01-01T00:00:00.000Z") })

    expect(await readdir(directory)).toEqual(["notes.txt"])
  })

  it("does nothing when there is no ledger directory", async () => {
    const dataRoot = await newRoot()
    expect(await pruneUsageLedger({ dataRoot })).toBe(0)
  })
})
