import { z } from "zod"

/**
 * One line of the generation ledger.
 *
 * The ledger answers a question the app could not answer at all before: what
 * did this machine actually spend on generation, and on what. It deliberately
 * records *quantities* — images produced, seconds of video asked for — and not
 * money. Quantities are facts the app observes; a price is a number that
 * differs per account, per region and per month, and inventing one would turn
 * an honest log into a wrong invoice.
 */
export type UsageModality = "image" | "video" | "text"

/**
 * How a request ended, from a billing point of view.
 *
 * The distinction that matters is `failed` versus `rejected`. A `rejected`
 * request never left this machine — a missing key, an unparseable body — so it
 * cannot have been charged. A `failed` request reached the provider and came
 * back an error, and most providers bill for those, or at least bill for the
 * ones that failed after the model started. Collapsing the two would either
 * hide real spend or invent spend that never happened.
 */
export type UsageOutcome = "succeeded" | "failed" | "rejected"

/** What `quantity` counts. Never mixed across units when totalling. */
export type UsageUnit = "image" | "second" | "request"

export const USAGE_UNIT_BY_MODALITY: Record<UsageModality, UsageUnit> = {
  image: "image",
  video: "second",
  text: "request",
}

/** Longest a detail string may be before it is dropped rather than stored. */
const MAX_DETAIL_LENGTH = 64
const MAX_MODEL_LENGTH = 256

export const usageRecordSchema = z
  .object({
    at: z.string().min(1).max(64),
    modality: z.enum(["image", "video", "text"]),
    model: z.string().min(1).max(MAX_MODEL_LENGTH),
    outcome: z.enum(["succeeded", "failed", "rejected"]),
    unit: z.enum(["image", "second", "request"]),
    quantity: z.number().finite().min(0).max(100_000),
    provider: z.string().min(1).max(64).optional(),
    detail: z.string().min(1).max(MAX_DETAIL_LENGTH).optional(),
  })
  .strict()

export type UsageRecord = z.infer<typeof usageRecordSchema>

function trimmed(value: string | undefined, limit: number) {
  const normalized = value?.trim() ?? ""
  if (!normalized) return undefined
  return normalized.length > limit ? normalized.slice(0, limit) : normalized
}

/**
 * Build a record from what a route knows at the moment it answers.
 *
 * Every field is normalised here rather than at each call site, so a route can
 * hand over whatever it has — a missing model, a NaN duration — without
 * writing a line that later breaks aggregation. A model it cannot name is
 * recorded as `unknown`, which is a true statement; dropping the record
 * instead would silently under-report spend.
 */
export function createUsageRecord(input: {
  readonly modality: UsageModality
  readonly outcome: UsageOutcome
  readonly model?: string
  readonly provider?: string
  readonly quantity?: number
  readonly detail?: string
  readonly at?: Date | string
}): UsageRecord {
  const at =
    typeof input.at === "string"
      ? input.at
      : (input.at ?? new Date()).toISOString()
  const rawQuantity = input.quantity
  const quantity =
    typeof rawQuantity === "number" && Number.isFinite(rawQuantity) && rawQuantity > 0
      ? Number(Math.min(100_000, rawQuantity).toFixed(3))
      : input.outcome === "rejected"
        ? 0
        : 1

  return {
    at,
    modality: input.modality,
    model: trimmed(input.model, MAX_MODEL_LENGTH) ?? "unknown",
    outcome: input.outcome,
    unit: USAGE_UNIT_BY_MODALITY[input.modality],
    // A rejected request produced nothing, whatever the caller passed.
    quantity: input.outcome === "rejected" ? 0 : quantity,
    ...(trimmed(input.provider, 64) ? { provider: trimmed(input.provider, 64) } : {}),
    ...(trimmed(input.detail, MAX_DETAIL_LENGTH)
      ? { detail: trimmed(input.detail, MAX_DETAIL_LENGTH) }
      : {}),
  }
}

/**
 * Parse one ledger line, returning null rather than throwing.
 *
 * The ledger is append-only NDJSON written from a live server, so its last
 * line can be torn by a crash mid-write. One unreadable line must cost exactly
 * that line — a parser that throws would make a single torn byte hide a whole
 * month of history.
 */
export function parseUsageLine(line: string): UsageRecord | null {
  const trimmedLine = line.trim()
  if (!trimmedLine) return null
  let raw: unknown
  try {
    raw = JSON.parse(trimmedLine)
  } catch {
    return null
  }
  const parsed = usageRecordSchema.safeParse(raw)
  if (!parsed.success) return null
  if (Number.isNaN(Date.parse(parsed.data.at))) return null
  return parsed.data
}
