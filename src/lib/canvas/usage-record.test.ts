import { describe, expect, it } from "vitest"

import { createUsageRecord, parseUsageLine, usageRecordSchema } from "./usage-record"

describe("creating a usage record", () => {
  it("counts one unit when the caller has no better number", () => {
    const record = createUsageRecord({ modality: "image", outcome: "succeeded" })
    expect(record).toMatchObject({ unit: "image", quantity: 1, model: "unknown" })
  })

  it("measures video in seconds", () => {
    const record = createUsageRecord({
      modality: "video",
      outcome: "succeeded",
      model: "veo-3.1-generate-001",
      quantity: 8,
    })
    expect(record.unit).toBe("second")
    expect(record.quantity).toBe(8)
  })

  it("records nothing billable for a request that never left this machine", () => {
    // A missing API key is not spend. Counting it would make a day of broken
    // configuration read as a day of heavy use.
    const record = createUsageRecord({
      modality: "image",
      outcome: "rejected",
      quantity: 4,
    })
    expect(record.quantity).toBe(0)
  })

  it("still records a request the provider rejected", () => {
    // Most providers bill for a request that reached the model and failed, so
    // dropping it would under-report real spend.
    expect(createUsageRecord({ modality: "image", outcome: "failed" }).quantity).toBe(1)
  })

  it("names an unknown model rather than dropping the line", () => {
    expect(createUsageRecord({ modality: "text", outcome: "failed", model: "   " }).model).toBe(
      "unknown"
    )
  })

  it("survives a caller passing nonsense quantities", () => {
    for (const quantity of [Number.NaN, Number.POSITIVE_INFINITY, -5, 0]) {
      const record = createUsageRecord({ modality: "image", outcome: "succeeded", quantity })
      expect(record.quantity).toBe(1)
    }
    expect(
      createUsageRecord({ modality: "video", outcome: "succeeded", quantity: 1e9 }).quantity
    ).toBe(100_000)
  })

  it("keeps optional fields off the record when they are empty", () => {
    const record = createUsageRecord({ modality: "text", outcome: "succeeded", detail: "  " })
    expect(record).not.toHaveProperty("detail")
    expect(record).not.toHaveProperty("provider")
  })

  it("stamps an ISO time by default and accepts a supplied one", () => {
    expect(Number.isNaN(Date.parse(createUsageRecord({ modality: "text", outcome: "succeeded" }).at))).toBe(
      false
    )
    expect(
      createUsageRecord({
        modality: "text",
        outcome: "succeeded",
        at: new Date("2026-03-04T05:06:07.000Z"),
      }).at
    ).toBe("2026-03-04T05:06:07.000Z")
  })

  it("truncates a model name long enough to bloat every line", () => {
    const record = createUsageRecord({
      modality: "image",
      outcome: "succeeded",
      model: "m".repeat(600),
    })
    expect(record.model.length).toBe(256)
  })
})

describe("what the ledger may never contain", () => {
  it("has no way to carry a prompt", () => {
    // The ledger is a spend log, not a history of what the user asked for.
    // Keeping the schema strict is what makes that a checkable property
    // rather than a promise in a comment.
    const record = createUsageRecord({ modality: "image", outcome: "succeeded" })
    expect(Object.keys(record).sort()).toEqual(
      ["at", "modality", "model", "outcome", "quantity", "unit"].sort()
    )
  })

  it("refuses a line that smuggled an extra field in", () => {
    expect(
      usageRecordSchema.safeParse({
        at: "2026-01-01T00:00:00.000Z",
        modality: "image",
        model: "m",
        outcome: "succeeded",
        unit: "image",
        quantity: 1,
        prompt: "一只猫",
      }).success
    ).toBe(false)
  })
})

describe("reading a ledger line", () => {
  it("round-trips a record it wrote", () => {
    const record = createUsageRecord({
      modality: "image",
      outcome: "succeeded",
      model: "gemini-3-pro-image",
      detail: "1024x1024",
    })
    expect(parseUsageLine(JSON.stringify(record))).toEqual(record)
  })

  it("loses only the torn line, not the file", () => {
    // The ledger is appended to by a live server; a crash mid-write leaves a
    // half-written last line. That must cost one line and nothing more.
    expect(parseUsageLine('{"at":"2026-01-01T00:00:00.000Z","modal')).toBeNull()
    expect(parseUsageLine("")).toBeNull()
    expect(parseUsageLine("   ")).toBeNull()
  })

  it("rejects a line whose shape does not match", () => {
    expect(parseUsageLine(JSON.stringify({ at: "2026-01-01T00:00:00.000Z" }))).toBeNull()
    expect(parseUsageLine(JSON.stringify([1, 2, 3]))).toBeNull()
  })

  it("rejects a line whose timestamp cannot be read", () => {
    // An unparseable date would fall into no calendar day and quietly vanish
    // from every total instead of being visibly wrong.
    expect(
      parseUsageLine(
        JSON.stringify({
          at: "not-a-date",
          modality: "image",
          model: "m",
          outcome: "succeeded",
          unit: "image",
          quantity: 1,
        })
      )
    ).toBeNull()
  })
})
