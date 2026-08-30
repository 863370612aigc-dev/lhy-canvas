import { describe, expect, it } from "vitest"

import { createUsageRecord, type UsageRecord } from "./usage-record"
import {
  USAGE_TREND_DAYS,
  localDayKey,
  resolveUsageBudget,
  summarizeUsage,
} from "./usage-summary"

const NOW = new Date("2026-03-15T02:00:00.000Z")

function record(patch: Partial<Parameters<typeof createUsageRecord>[0]>): UsageRecord {
  return createUsageRecord({
    modality: "image",
    outcome: "succeeded",
    model: "gemini-3-pro-image",
    at: NOW,
    ...patch,
  })
}

describe("the reader's calendar", () => {
  it("buckets by the reader's own day, not by UTC", () => {
    // 02:00 UTC is already mid-morning in UTC+8. Bucketing in UTC would tell
    // that reader their morning's work happened yesterday.
    expect(localDayKey("2026-03-15T02:00:00.000Z", -480)).toBe("2026-03-15")
    expect(localDayKey("2026-03-15T02:00:00.000Z", 0)).toBe("2026-03-15")
    expect(localDayKey("2026-03-14T22:00:00.000Z", -480)).toBe("2026-03-15")
    expect(localDayKey("2026-03-15T02:00:00.000Z", 300)).toBe("2026-03-14")
  })

  it("returns nothing for a timestamp it cannot read", () => {
    expect(localDayKey("nonsense", 0)).toBe("")
  })
})

describe("summarising the ledger", () => {
  it("totals today by unit, keeping units apart", () => {
    const summary = summarizeUsage(
      [
        record({}),
        record({}),
        record({ modality: "video", quantity: 8, model: "veo-3.1-generate-001" }),
        record({ modality: "text", model: "gemini-3-pro" }),
      ],
      { now: NOW }
    )
    expect(summary.today).toMatchObject({ images: 2, videoSeconds: 8, textRequests: 1 })
  })

  it("counts a rejected request without counting it as usage", () => {
    // Otherwise a day spent fixing a broken key reads as a day of spend.
    const summary = summarizeUsage([record({ outcome: "rejected" })], { now: NOW })
    expect(summary.today.images).toBe(0)
    expect(summary.today.rejected).toBe(1)
  })

  it("counts a provider-side failure as usage, because it is usually billed", () => {
    const summary = summarizeUsage([record({ outcome: "failed" })], { now: NOW })
    expect(summary.today.images).toBe(1)
    expect(summary.today.failed).toBe(1)
  })

  it("leaves yesterday out of today but keeps it in the month", () => {
    const summary = summarizeUsage(
      [record({ at: new Date("2026-03-14T02:00:00.000Z") }), record({})],
      { now: NOW }
    )
    expect(summary.today.images).toBe(1)
    expect(summary.month.images).toBe(2)
  })

  it("keeps last month out of this month's total", () => {
    const summary = summarizeUsage(
      [record({ at: new Date("2026-02-28T02:00:00.000Z") }), record({})],
      { now: NOW }
    )
    expect(summary.month.images).toBe(1)
  })

  it("ignores a record whose timestamp cannot be read", () => {
    const broken = { ...record({}), at: "nonsense" } as UsageRecord
    expect(summarizeUsage([broken], { now: NOW }).today.images).toBe(0)
  })

  it("reports nothing but empty structures for an empty ledger", () => {
    const summary = summarizeUsage([], { now: NOW })
    expect(summary.today.images).toBe(0)
    expect(summary.byModel).toEqual([])
    expect(summary.latestAt).toBeUndefined()
    expect(summary.trend).toHaveLength(USAGE_TREND_DAYS)
  })
})

describe("per-model breakdown", () => {
  it("keeps one model's image and video use apart", () => {
    // A model name can be reused across slots; adding seconds to images would
    // produce a number in no unit at all.
    const summary = summarizeUsage(
      [
        record({ model: "shared", modality: "image" }),
        record({ model: "shared", modality: "video", quantity: 5 }),
      ],
      { now: NOW }
    )
    expect(summary.byModel).toHaveLength(2)
  })

  it("puts the heaviest model first", () => {
    const summary = summarizeUsage(
      [record({ model: "light" }), record({ model: "heavy" }), record({ model: "heavy" })],
      { now: NOW }
    )
    expect(summary.byModel[0]).toMatchObject({ model: "heavy", billable: 2 })
  })

  it("covers this month only, matching the heading it sits under", () => {
    // The ledger is read two months deep so the 1st still has a trend to draw;
    // counting all of it here would report last month's totals under a "this
    // month" heading for the whole of this one.
    const summary = summarizeUsage(
      [
        record({ model: "last-month", at: new Date("2026-02-20T02:00:00.000Z") }),
        record({ model: "this-month" }),
      ],
      { now: NOW }
    )
    expect(summary.byModel.map((entry) => entry.model)).toEqual(["this-month"])
  })

  it("agrees with the month total it sits beside", () => {
    const summary = summarizeUsage(
      [
        record({ model: "a", at: new Date("2026-02-20T02:00:00.000Z") }),
        record({ model: "a" }),
        record({ model: "b" }),
      ],
      { now: NOW }
    )
    const billable = summary.byModel.reduce((sum, entry) => sum + entry.billable, 0)
    expect(billable).toBe(summary.month.images)
  })

  it("orders ties by name so the list does not reshuffle between reads", () => {
    const summary = summarizeUsage([record({ model: "b" }), record({ model: "a" })], { now: NOW })
    expect(summary.byModel.map((entry) => entry.model)).toEqual(["a", "b"])
  })
})

describe("the activity strip", () => {
  it("fills in the days nothing happened", () => {
    // A strip that only shows busy days packs a quiet fortnight into a solid
    // bar and implies constant activity.
    const summary = summarizeUsage([record({})], { now: NOW, days: 5 })
    expect(summary.trend).toHaveLength(5)
    expect(summary.trend.map((day) => day.date)).toEqual([
      "2026-03-11",
      "2026-03-12",
      "2026-03-13",
      "2026-03-14",
      "2026-03-15",
    ])
    expect(summary.trend.at(-1)?.images).toBe(1)
    expect(summary.trend[0]?.images).toBe(0)
  })

  it("ends on today, so the newest bar is the one nearest the eye", () => {
    const summary = summarizeUsage([], { now: NOW, days: 3 })
    expect(summary.trend.at(-1)?.date).toBe(localDayKey(NOW, 0))
  })

  it("marks the days that had failures", () => {
    const summary = summarizeUsage([record({ outcome: "failed" })], { now: NOW, days: 2 })
    expect(summary.trend.at(-1)?.failed).toBe(1)
  })
})

describe("the daily cap", () => {
  it("stays off when the user has not set one", () => {
    // A cap nobody chose would fire on an ordinary day and train the user to
    // ignore the warning.
    expect(resolveUsageBudget({ images: 500, dailyImageCap: 0 })).toEqual({
      state: "off",
      ratio: 0,
    })
  })

  it("warns before the cap and again once it is passed", () => {
    expect(resolveUsageBudget({ images: 40, dailyImageCap: 100 }).state).toBe("under")
    expect(resolveUsageBudget({ images: 80, dailyImageCap: 100 }).state).toBe("near")
    expect(resolveUsageBudget({ images: 100, dailyImageCap: 100 }).state).toBe("over")
    expect(resolveUsageBudget({ images: 250, dailyImageCap: 100 }).ratio).toBe(2.5)
  })

  it("treats a negative or fractional cap as the user's intent, not as a crash", () => {
    expect(resolveUsageBudget({ images: 1, dailyImageCap: -5 }).state).toBe("off")
    expect(resolveUsageBudget({ images: 1, dailyImageCap: 2.9 }).state).toBe("under")
  })
})
