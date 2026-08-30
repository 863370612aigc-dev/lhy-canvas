"use client"

import { describeSkipped, type BulkExportPlan } from "@/lib/canvas/bulk-export/plan"

export type BulkExportBarState = "idle" | "running" | "done"

/**
 * The bar that appears when several nodes are selected.
 *
 * It states what the export will contain *before* it runs — how many files,
 * how many nodes were left out and why — because a selection of twenty nodes
 * is exactly the case where the user cannot check by eye whether every one of
 * them actually has a result yet.
 */
export function CanvasBulkExportBar({
  plan,
  state,
  progress,
  outcome,
  onExport,
  onCancel,
  onDismiss,
}: {
  readonly plan: BulkExportPlan
  readonly state: BulkExportBarState
  readonly progress: { readonly done: number; readonly total: number } | null
  readonly outcome: string | null
  readonly onExport: () => void
  readonly onCancel: () => void
  readonly onDismiss: () => void
}) {
  const skipped = describeSkipped(plan.skipped)
  const canExport = state === "idle" && !plan.blocked && plan.files.length > 0
  const percent =
    progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0

  return (
    <div
      role="region"
      aria-label="批量导出"
      className="pointer-events-auto absolute bottom-6 left-1/2 z-30 w-[min(560px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-2xl border border-white/12 bg-[#17171c]/95 shadow-[0_18px_60px_rgb(0_0_0/0.5)] backdrop-blur-xl"
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-[13.5px] ${
              plan.blocked ? "text-amber-300" : "text-white/85"
            }`}
          >
            {state === "done" && outcome ? outcome : plan.summary}
          </p>
          {skipped.length > 0 && state !== "done" ? (
            <p className="mt-0.5 truncate text-[12px] text-white/40">
              未包含：{skipped.join("、")}
            </p>
          ) : null}
        </div>

        {state === "running" ? (
          <button
            type="button"
            onClick={onCancel}
            className="shrink-0 rounded-lg border border-white/12 px-3 py-1.5 text-[13px] text-white/70 transition-colors hover:bg-white/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          >
            取消
          </button>
        ) : state === "done" ? (
          <button
            type="button"
            onClick={onDismiss}
            className="shrink-0 rounded-lg border border-white/12 px-3 py-1.5 text-[13px] text-white/70 transition-colors hover:bg-white/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          >
            知道了
          </button>
        ) : (
          <button
            type="button"
            onClick={onExport}
            disabled={!canExport}
            className="shrink-0 rounded-lg bg-white px-3.5 py-1.5 text-[13px] font-medium text-black transition-opacity disabled:opacity-35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          >
            打包下载
          </button>
        )}
      </div>

      {state === "running" && progress ? (
        <div
          role="progressbar"
          aria-label="导出进度"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
          className="h-0.5 bg-white/[0.08]"
        >
          <div
            className="h-full bg-[var(--primary)] transition-[width] duration-200 motion-reduce:transition-none"
            style={{ width: `${percent}%` }}
          />
        </div>
      ) : null}
    </div>
  )
}
