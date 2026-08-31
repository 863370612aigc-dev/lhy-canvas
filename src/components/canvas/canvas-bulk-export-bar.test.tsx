/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { planBulkExport, type BulkExportCandidate } from "@/lib/canvas/bulk-export/plan"
import { CanvasBulkExportBar, type BulkExportBarState } from "./canvas-bulk-export-bar"

afterEach(cleanup)

const candidates = (count: number, patch: Partial<BulkExportCandidate> = {}) =>
  Array.from({ length: count }, (_, index) => ({
    nodeId: `n${index}`,
    kind: "image" as const,
    ready: true,
    y: index * 1000,
    ...patch,
  }))

function renderBar(options: {
  readonly plan?: ReturnType<typeof planBulkExport>
  readonly state?: BulkExportBarState
  readonly progress?: { done: number; total: number } | null
  readonly outcome?: string | null
} = {}) {
  const handlers = { onExport: vi.fn(), onCancel: vi.fn(), onDismiss: vi.fn() }
  render(
    <CanvasBulkExportBar
      plan={options.plan ?? planBulkExport({ candidates: candidates(3) })}
      state={options.state ?? "idle"}
      progress={options.progress ?? null}
      outcome={options.outcome ?? null}
      {...handlers}
    />
  )
  return handlers
}

describe("before the export runs", () => {
  it("says how many files will be produced", () => {
    renderBar()
    expect(screen.getByText("导出 3 个文件")).toBeTruthy()
  })

  it("names what was left out, so a big selection can be checked at a glance", () => {
    // With twenty nodes selected the user cannot see by eye which ones still
    // have no result.
    renderBar({
      plan: planBulkExport({
        candidates: [
          ...candidates(2),
          { nodeId: "pending", kind: "image", ready: false },
          { nodeId: "text", kind: null, ready: true },
        ],
      }),
    })
    expect(screen.getByText(/未包含：/)).toBeTruthy()
    expect(screen.getByText(/1 个还没有生成结果/)).toBeTruthy()
  })

  it("runs the export when the button is pressed", async () => {
    const user = userEvent.setup()
    const handlers = renderBar()
    await user.click(screen.getByRole("button", { name: "打包下载" }))
    expect(handlers.onExport).toHaveBeenCalledTimes(1)
  })

  it("refuses to start when the plan is blocked", async () => {
    const user = userEvent.setup()
    const handlers = renderBar({
      plan: planBulkExport({ candidates: candidates(200) }),
    })
    const button = screen.getByRole("button", { name: "打包下载" })
    expect(button).toHaveProperty("disabled", true)
    await user.click(button)
    expect(handlers.onExport).not.toHaveBeenCalled()
  })

  it("refuses to start when nothing in the selection is exportable", () => {
    renderBar({
      plan: planBulkExport({ candidates: [{ nodeId: "text", kind: null, ready: true }] }),
    })
    expect(screen.getByRole("button", { name: "打包下载" })).toHaveProperty("disabled", true)
  })
})

describe("while the export runs", () => {
  it("shows real progress rather than an indeterminate spinner", () => {
    // The user has just asked for sixty files; "something is happening" is not
    // enough to decide whether to wait.
    renderBar({ state: "running", progress: { done: 3, total: 12 } })
    const bar = screen.getByRole("progressbar", { name: "导出进度" })
    expect(bar.getAttribute("aria-valuenow")).toBe("3")
    expect(bar.getAttribute("aria-valuemax")).toBe("12")
  })

  it("offers cancel instead of a second export", async () => {
    const user = userEvent.setup()
    const handlers = renderBar({ state: "running", progress: { done: 1, total: 5 } })
    expect(screen.queryByRole("button", { name: "打包下载" })).toBeNull()
    await user.click(screen.getByRole("button", { name: "取消" }))
    expect(handlers.onCancel).toHaveBeenCalledTimes(1)
  })
})

describe("after the export", () => {
  it("reports the outcome, including a partial one", () => {
    renderBar({ state: "done", outcome: "已导出 9 个文件，3 个读取失败" })
    expect(screen.getByText("已导出 9 个文件，3 个读取失败")).toBeTruthy()
  })

  it("waits for the user to dismiss it", async () => {
    const user = userEvent.setup()
    const handlers = renderBar({ state: "done", outcome: "已导出 3 个文件" })
    await user.click(screen.getByRole("button", { name: "知道了" }))
    expect(handlers.onDismiss).toHaveBeenCalledTimes(1)
  })
})
