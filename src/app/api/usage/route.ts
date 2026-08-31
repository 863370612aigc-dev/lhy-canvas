import { rm } from "node:fs/promises"

import { inspectUserDataArea } from "@/lib/canvas/user-data-root"
import { validateSameOriginWrite } from "@/lib/server/request-security"
import { pruneUsageLedger, readUsageRecords } from "@/lib/server/usage-ledger"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const MAX_MONTHS = 12

/**
 * Hand back the raw ledger rather than a summary.
 *
 * The interesting totals are per calendar day, and only the browser knows
 * which calendar the reader is in. Summarising here would mean either
 * bucketing in UTC — wrong for everyone outside it — or taking the reader's
 * offset as a request parameter, which is the same computation with an extra
 * round trip. The volume is small enough that the honest answer is to send the
 * lines.
 */
const DEFAULT_MONTHS = 2

export async function GET(request: Request) {
  // `searchParams.get` returns null when the parameter is absent, and
  // `Number(null)` is 0 — finite, so a plain `Number.isFinite` check would
  // clamp the default to one month and quietly make the trend strip stop at
  // the first of the month.
  const raw = new URL(request.url).searchParams.get("months")
  const requested = raw === null ? Number.NaN : Number(raw)
  const months = Number.isFinite(requested)
    ? Math.min(MAX_MONTHS, Math.max(1, Math.trunc(requested)))
    : DEFAULT_MONTHS

  const records = await readUsageRecords({ months })
  void pruneUsageLedger()
  return Response.json({ records })
}

/** Clear the ledger. The records are an observation, so losing them is safe. */
export async function DELETE(request: Request) {
  const rejected = validateSameOriginWrite(request)
  if (rejected) return rejected

  try {
    const directory = await inspectUserDataArea("usage")
    await rm(directory, { recursive: true, force: true })
  } catch {
    // Nothing written yet, or nothing to remove. Either way the ledger is now
    // empty, which is what the caller asked for.
  }
  return Response.json({ cleared: true })
}
