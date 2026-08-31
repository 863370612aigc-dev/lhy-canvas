"use client"

import { useCallback, useEffect, useMemo, useState } from "react"

import { usageRecordSchema, type UsageRecord } from "@/lib/canvas/usage-record"
import {
  USAGE_TREND_DAYS,
  resolveUsageBudget,
  summarizeUsage,
  type UsageDay,
  type UsageSummary,
} from "@/lib/canvas/usage-summary"

type LoadState = "loading" | "ready" | "failed"

/**
 * Read the ledger, dropping any line this build cannot understand.
 *
 * A record written by a newer version, or hand-edited, costs its own line and
 * nothing else — the same rule the server parser follows, for the same reason.
 */
async function fetchLedger(signal: AbortSignal): Promise<UsageRecord[]> {
  const response = await fetch("/api/usage?months=2", { cache: "no-store", signal })
  if (!response.ok) throw new Error(String(response.status))
  const payload: unknown = await response.json()
  const raw = (payload as { records?: unknown }).records
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry) => {
    const record = usageRecordSchema.safeParse(entry)
    return record.success ? [record.data] : []
  })
}

const MODALITY_LABELS = { image: "图片", video: "视频", text: "文本" } as const

function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

function dayLabel(date: string) {
  const [, month, day] = date.split("-")
  return `${Number(month)}/${Number(day)}`
}

/** How much of a day's bar to fill, against the busiest day on screen. */
function barHeight(day: UsageDay, peak: number) {
  const value = day.images + day.videoSeconds / 8 + day.textRequests / 4
  if (peak <= 0 || value <= 0) return 0
  return Math.max(6, Math.round((value / peak) * 100))
}

function dayWeight(day: UsageDay) {
  return day.images + day.videoSeconds / 8 + day.textRequests / 4
}

function Metric({
  label,
  value,
  unit,
  tone = "default",
}: {
  readonly label: string
  readonly value: string
  readonly unit: string
  readonly tone?: "default" | "warn"
}) {
  return (
    // Grouped and labelled so the number is never read — by a screen reader or
    // by a test — detached from what it counts.
    <div role="group" aria-label={label} className="flex-1 px-4 py-4 sm:px-5">
      <p aria-hidden="true" className="text-[12px] font-medium uppercase tracking-[0.12em] text-white/35">
        {label}
      </p>
      <p className="mt-1.5 flex items-baseline gap-1.5">
        <span
          className={`text-[26px] font-semibold leading-none tracking-tight tabular-nums ${
            tone === "warn" && value !== "0" ? "text-amber-300" : "text-white/95"
          }`}
        >
          {value}
        </span>
        <span className="text-[12.5px] text-white/40">{unit}</span>
      </p>
    </div>
  )
}

/**
 * What this machine has actually spent on generation.
 *
 * Everything here is a count the app observed, never money: prices differ per
 * account, per region and per month, so a figure in yuan would be a guess
 * wearing the clothes of an invoice. Counts are checkable against the
 * provider's own console; an invented price is not.
 */
export function UsagePanel({ dailyImageCap }: { readonly dailyImageCap: number }) {
  const [records, setRecords] = useState<readonly UsageRecord[]>([])
  const [state, setState] = useState<LoadState>("loading")
  const [clearing, setClearing] = useState(false)

  // Bumping this is how the clear button asks for a fresh read: the fetch
  // lives in one effect, so there is a single place that can cancel it.
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchLedger(controller.signal)
      .then((parsed) => {
        if (controller.signal.aborted) return
        setRecords(parsed)
        setState("ready")
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("failed")
      })
    return () => controller.abort()
  }, [reloadToken])

  const summary: UsageSummary = useMemo(
    () =>
      summarizeUsage(records, {
        // The reader's own calendar, so "今天" means their today.
        offsetMinutes: new Date().getTimezoneOffset(),
        days: USAGE_TREND_DAYS,
      }),
    [records]
  )

  const budget = resolveUsageBudget({ images: summary.today.images, dailyImageCap })
  const peak = Math.max(0, ...summary.trend.map(dayWeight))

  const clear = useCallback(async () => {
    setClearing(true)
    try {
      await fetch("/api/usage", { method: "DELETE" })
      setReloadToken((token) => token + 1)
    } finally {
      setClearing(false)
    }
  }, [])

  if (state === "loading") {
    return (
      <div className="rounded-xl border border-white/10 bg-[#18181d] px-5 py-8 text-[13px] text-white/40">
        正在读取用量台账…
      </div>
    )
  }

  if (state === "failed") {
    return (
      <div className="rounded-xl border border-white/10 bg-[#18181d] px-5 py-8 text-[13px] text-white/50">
        读不到用量台账。台账保存在本机数据目录，画布服务没有运行时无法读取。
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#18181d]">
        <div className="flex flex-col divide-y divide-white/[0.07] sm:flex-row sm:divide-x sm:divide-y-0">
          <Metric label="今天 图片" value={formatNumber(summary.today.images)} unit="张" />
          <Metric label="今天 视频" value={formatNumber(summary.today.videoSeconds)} unit="秒" />
          <Metric label="今天 文本" value={formatNumber(summary.today.textRequests)} unit="次" />
          <Metric
            label="今天 失败"
            value={formatNumber(summary.today.failed)}
            unit="次"
            tone="warn"
          />
        </div>

        {budget.state !== "off" ? (
          <div className="border-t border-white/[0.07] px-4 py-3.5 sm:px-5">
            <div className="mb-2 flex items-baseline justify-between text-[12.5px]">
              <span className="text-white/45">今日图片额度</span>
              <span className="tabular-nums text-white/60">
                {formatNumber(summary.today.images)} / {dailyImageCap} 张
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="今日图片额度"
              aria-valuemin={0}
              aria-valuemax={dailyImageCap}
              aria-valuenow={summary.today.images}
              className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]"
            >
              <div
                className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${
                  budget.state === "over"
                    ? "bg-red-400"
                    : budget.state === "near"
                      ? "bg-amber-300"
                      : "bg-[var(--primary)]"
                }`}
                style={{ width: `${Math.min(100, budget.ratio * 100)}%` }}
              />
            </div>
            {budget.state === "over" ? (
              <p className="mt-2 text-[12.5px] text-red-300/90">已超出你设定的今日额度。</p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="rounded-xl border border-white/10 bg-[#18181d] px-4 py-4 sm:px-5">
        <p className="text-[12px] font-medium uppercase tracking-[0.12em] text-white/35">
          最近 {USAGE_TREND_DAYS} 天
        </p>
        <div className="mt-3 flex h-20 items-end gap-1.5">
          {summary.trend.map((day) => {
            const height = barHeight(day, peak)
            return (
              <div key={day.date} className="group flex flex-1 flex-col items-center gap-1.5">
                <div className="flex h-16 w-full items-end justify-center">
                  <div
                    title={`${day.date}：图片 ${formatNumber(day.images)} 张 · 视频 ${formatNumber(day.videoSeconds)} 秒 · 文本 ${formatNumber(day.textRequests)} 次`}
                    // A quiet day still draws a hairline. An empty column would
                    // read as missing data rather than as a day with no work,
                    // so the height is set here rather than by a class an
                    // inline style would override.
                    style={height === 0 ? { height: "1px" } : { height: `${height}%` }}
                    className={`w-full rounded-[3px] ${
                      height === 0
                        ? "bg-white/[0.08]"
                        : day.failed > 0
                          ? "bg-amber-300/70"
                          : "bg-[var(--primary)]/70"
                    }`}
                  />
                </div>
                <span className="text-[10px] tabular-nums text-white/25">{dayLabel(day.date)}</span>
              </div>
            )
          })}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#18181d]">
        <div className="flex items-center justify-between px-4 py-3 sm:px-5">
          <p className="text-[12px] font-medium uppercase tracking-[0.12em] text-white/35">
            本月按模型
          </p>
          <button
            type="button"
            onClick={() => void clear()}
            disabled={clearing}
            className="rounded-lg border border-white/12 px-2.5 py-1 text-[12.5px] text-white/55 transition-colors hover:bg-white/[0.07] hover:text-white/80 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          >
            清空台账
          </button>
        </div>
        {summary.byModel.length === 0 ? (
          <p className="border-t border-white/[0.07] px-4 py-6 text-[13px] text-white/35 sm:px-5">
            还没有记录。生成一张图片或一段视频后，这里会出现该模型的用量。
          </p>
        ) : (
          <ul className="border-t border-white/[0.07]">
            {summary.byModel.map((entry) => (
              <li
                key={`${entry.modality}:${entry.model}`}
                className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-4 py-3 last:border-b-0 sm:px-5"
              >
                <div className="min-w-0">
                  <p className="truncate font-mono text-[12.5px] text-white/80">{entry.model}</p>
                  <p className="mt-0.5 text-[12px] text-white/35">
                    {MODALITY_LABELS[entry.modality]}
                    {entry.failed > 0 ? ` · 失败 ${entry.failed} 次` : ""}
                    {entry.rejected > 0 ? ` · 未发出 ${entry.rejected} 次` : ""}
                  </p>
                </div>
                <span className="shrink-0 text-[13px] tabular-nums text-white/70">
                  {formatNumber(entry.billable)}
                  <span className="ml-1 text-[12px] text-white/35">
                    {entry.modality === "image" ? "张" : entry.modality === "video" ? "秒" : "次"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="px-1 text-[12.5px] leading-relaxed text-white/35">
        台账只记录数量，不记录金额：单价随账号、区域和时间变化，写一个数字上去等于伪造账单。
        「失败」是已经发到服务商、但没拿回结果的请求，多数服务商仍会计费；「未发出」是没离开本机的请求，不会计费。
      </p>
    </div>
  )
}
