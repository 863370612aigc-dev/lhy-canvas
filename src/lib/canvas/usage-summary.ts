import type { UsageModality, UsageOutcome, UsageRecord } from "./usage-record"

/** How many days the activity strip covers. */
export const USAGE_TREND_DAYS = 14

export type UsageTotals = {
  /** Images the provider actually returned. */
  readonly images: number
  /** Seconds of video asked for. */
  readonly videoSeconds: number
  readonly textRequests: number
  readonly succeeded: number
  /** Reached the provider and came back an error — possibly still billed. */
  readonly failed: number
  /** Never left this machine, so certainly not billed. */
  readonly rejected: number
}

export type UsageModelTotals = UsageTotals & {
  readonly model: string
  readonly modality: UsageModality
  /** Total billable units for this model, in this model's own unit. */
  readonly billable: number
}

/**
 * Note on `byModel`: it covers **this month only**, the same window as
 * `month`. The ledger is read two months deep so the first of the month still
 * has recent history to draw a trend from, and counting all of it here would
 * report August's totals under a "this month" heading for the whole of
 * September.
 */

export type UsageDay = {
  /** `YYYY-MM-DD` in the reader's own calendar. */
  readonly date: string
  readonly images: number
  readonly videoSeconds: number
  readonly textRequests: number
  readonly failed: number
}

export type UsageSummary = {
  readonly today: UsageTotals
  readonly month: UsageTotals
  readonly byModel: readonly UsageModelTotals[]
  readonly trend: readonly UsageDay[]
  readonly latestAt?: string
}

const EMPTY: UsageTotals = {
  images: 0,
  videoSeconds: 0,
  textRequests: 0,
  succeeded: 0,
  failed: 0,
  rejected: 0,
}

/**
 * The calendar day a timestamp falls on, for a reader at a given offset.
 *
 * `offsetMinutes` uses `Date.prototype.getTimezoneOffset()`'s sign — minutes
 * to add to local time to reach UTC — so a caller can pass its own value
 * straight through. Bucketing in UTC instead would tell a reader in UTC+8 that
 * everything they made before 08:00 happened yesterday, which is exactly the
 * kind of quietly-wrong number that makes a usage page untrustworthy.
 */
export function localDayKey(at: string | number | Date, offsetMinutes: number): string {
  const time = at instanceof Date ? at.getTime() : typeof at === "number" ? at : Date.parse(at)
  if (!Number.isFinite(time)) return ""
  return new Date(time - offsetMinutes * 60_000).toISOString().slice(0, 10)
}

function accumulate(totals: UsageTotals, record: UsageRecord): UsageTotals {
  const outcome: UsageOutcome = record.outcome
  const billable = outcome === "rejected" ? 0 : record.quantity
  return {
    images: totals.images + (record.modality === "image" ? billable : 0),
    videoSeconds: totals.videoSeconds + (record.modality === "video" ? billable : 0),
    textRequests: totals.textRequests + (record.modality === "text" ? billable : 0),
    succeeded: totals.succeeded + (outcome === "succeeded" ? 1 : 0),
    failed: totals.failed + (outcome === "failed" ? 1 : 0),
    rejected: totals.rejected + (outcome === "rejected" ? 1 : 0),
  }
}

function round(totals: UsageTotals): UsageTotals {
  return {
    ...totals,
    images: Number(totals.images.toFixed(2)),
    videoSeconds: Number(totals.videoSeconds.toFixed(1)),
    textRequests: Number(totals.textRequests.toFixed(0)),
  }
}

function billableUnits(totals: UsageTotals, modality: UsageModality) {
  if (modality === "image") return totals.images
  if (modality === "video") return totals.videoSeconds
  return totals.textRequests
}

/**
 * Roll the ledger up for display.
 *
 * Two rules carry the meaning of the page. Rejected requests are counted, but
 * never as usage: a day of failed key configuration would otherwise read as a
 * day of heavy spend. And the trend fills in the days nothing happened, so the
 * strip shows real gaps instead of packing a quiet fortnight into a solid bar
 * and implying constant activity.
 */
export function summarizeUsage(
  records: readonly UsageRecord[],
  options: {
    readonly now?: Date
    readonly offsetMinutes?: number
    readonly days?: number
  } = {}
): UsageSummary {
  const now = options.now ?? new Date()
  const offsetMinutes = options.offsetMinutes ?? 0
  const days = Math.max(1, Math.trunc(options.days ?? USAGE_TREND_DAYS))
  const todayKey = localDayKey(now, offsetMinutes)
  const monthKey = todayKey.slice(0, 7)

  let today = EMPTY
  let month = EMPTY
  let latestAt: string | undefined
  const perModel = new Map<string, { modality: UsageModality; model: string; totals: UsageTotals }>()
  const perDay = new Map<string, UsageDay>()

  for (const record of records) {
    const dayKey = localDayKey(record.at, offsetMinutes)
    if (!dayKey) continue
    if (!latestAt || record.at > latestAt) latestAt = record.at
    if (dayKey === todayKey) today = accumulate(today, record)
    if (dayKey.startsWith(monthKey)) {
      month = accumulate(month, record)

      const modelKey = `${record.modality}:${record.model}`
      const entry = perModel.get(modelKey) ?? {
        modality: record.modality,
        model: record.model,
        totals: EMPTY,
      }
      entry.totals = accumulate(entry.totals, record)
      perModel.set(modelKey, entry)
    }

    const billable = record.outcome === "rejected" ? 0 : record.quantity
    const day = perDay.get(dayKey) ?? {
      date: dayKey,
      images: 0,
      videoSeconds: 0,
      textRequests: 0,
      failed: 0,
    }
    perDay.set(dayKey, {
      date: dayKey,
      images: day.images + (record.modality === "image" ? billable : 0),
      videoSeconds: day.videoSeconds + (record.modality === "video" ? billable : 0),
      textRequests: day.textRequests + (record.modality === "text" ? billable : 0),
      failed: day.failed + (record.outcome === "failed" ? 1 : 0),
    })
  }

  const trend: UsageDay[] = []
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = localDayKey(now.getTime() - offset * 86_400_000, offsetMinutes)
    const day = perDay.get(date)
    trend.push(
      day
        ? {
            ...day,
            images: Number(day.images.toFixed(2)),
            videoSeconds: Number(day.videoSeconds.toFixed(1)),
          }
        : { date, images: 0, videoSeconds: 0, textRequests: 0, failed: 0 }
    )
  }

  const byModel = [...perModel.values()]
    .map(({ model, modality, totals }) => ({
      ...round(totals),
      model,
      modality,
      billable: Number(billableUnits(round(totals), modality).toFixed(2)),
    }))
    .sort((a, b) => b.billable - a.billable || a.model.localeCompare(b.model))

  return {
    today: round(today),
    month: round(month),
    byModel,
    trend,
    ...(latestAt ? { latestAt } : {}),
  }
}

/**
 * Whether today's activity has passed the cap the user set.
 *
 * The cap is on images, because that is the unit this app spends most of and
 * the only one a user can reason about without a price list. Zero means no cap
 * — a cap of zero would fire on the first generation of every day and train
 * the user to ignore the warning.
 */
export function resolveUsageBudget(input: {
  readonly images: number
  readonly dailyImageCap: number
}): { readonly state: "off" | "under" | "near" | "over"; readonly ratio: number } {
  const cap = Math.max(0, Math.trunc(input.dailyImageCap))
  if (cap === 0) return { state: "off", ratio: 0 }
  const ratio = Number((Math.max(0, input.images) / cap).toFixed(3))
  if (ratio >= 1) return { state: "over", ratio }
  if (ratio >= 0.8) return { state: "near", ratio }
  return { state: "under", ratio }
}
