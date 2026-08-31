/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { createUsageRecord, type UsageRecord } from "@/lib/canvas/usage-record"
import { UsagePanel } from "./usage-panel"

function stubLedger(records: readonly UsageRecord[]) {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
    init?.method === "DELETE"
      ? Response.json({ cleared: true })
      : Response.json({ records })
  )
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date("2026-03-15T04:00:00.000Z"))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("usage panel", () => {
  it("shows today's counts once the ledger loads", async () => {
    stubLedger([
      createUsageRecord({ modality: "image", outcome: "succeeded", model: "gemini-3-pro-image" }),
      createUsageRecord({ modality: "image", outcome: "succeeded", model: "gemini-3-pro-image" }),
      createUsageRecord({
        modality: "video",
        outcome: "succeeded",
        model: "veo-3.1-generate-001",
        quantity: 8,
      }),
    ])

    render(<UsagePanel dailyImageCap={0} />)

    const images = await screen.findByRole("group", { name: "今天 图片" })
    expect(within(images).getByText("2")).toBeTruthy()
    expect(within(screen.getByRole("group", { name: "今天 视频" })).getByText("8")).toBeTruthy()
    expect(within(screen.getByRole("group", { name: "今天 失败" })).getByText("0")).toBeTruthy()
    expect(screen.getByText("gemini-3-pro-image")).toBeTruthy()
  })

  it("says so plainly when nothing has been generated yet", async () => {
    stubLedger([])
    render(<UsagePanel dailyImageCap={0} />)
    expect(await screen.findByText(/还没有记录/)).toBeTruthy()
  })

  it("explains itself rather than showing zeros when the ledger cannot be read", async () => {
    // Zeros would be a claim about spend. "Could not read" is the truth.
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })))
    render(<UsagePanel dailyImageCap={0} />)
    expect(await screen.findByText(/读不到用量台账/)).toBeTruthy()
  })

  it("drops a line it cannot understand instead of failing the whole page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          records: [
            { nonsense: true },
            createUsageRecord({ modality: "image", outcome: "succeeded", model: "kept" }),
          ],
        })
      )
    )

    render(<UsagePanel dailyImageCap={0} />)

    expect(await screen.findByText("kept")).toBeTruthy()
  })

  it("hides the quota bar until the user sets a cap", async () => {
    stubLedger([createUsageRecord({ modality: "image", outcome: "succeeded" })])
    const { rerender } = render(<UsagePanel dailyImageCap={0} />)
    await screen.findByRole("group", { name: "今天 图片" })
    expect(screen.queryByRole("progressbar")).toBeNull()

    rerender(<UsagePanel dailyImageCap={10} />)
    await waitFor(() => expect(screen.getByRole("progressbar")).toBeTruthy())
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("1")
  })

  it("calls out a day that went past the cap", async () => {
    stubLedger([
      createUsageRecord({ modality: "image", outcome: "succeeded" }),
      createUsageRecord({ modality: "image", outcome: "succeeded" }),
    ])
    render(<UsagePanel dailyImageCap={2} />)
    expect(await screen.findByText(/已超出你设定的今日额度/)).toBeTruthy()
  })

  it("separates a request that was never sent from one the provider refused", async () => {
    // One of these was billed and the other cannot have been; a single
    // "failed" count would hide that.
    stubLedger([
      createUsageRecord({ modality: "image", outcome: "failed", model: "m" }),
      createUsageRecord({ modality: "image", outcome: "rejected", model: "m" }),
    ])

    render(<UsagePanel dailyImageCap={0} />)

    expect(await screen.findByText(/失败 1 次 · 未发出 1 次/)).toBeTruthy()
  })

  it("re-reads the ledger after clearing it", async () => {
    let cleared = false
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        cleared = true
        return Response.json({ cleared: true })
      }
      return Response.json({
        records: cleared
          ? []
          : [createUsageRecord({ modality: "image", outcome: "succeeded", model: "gone" })],
      })
    })
    vi.stubGlobal("fetch", fetchMock)
    const user = userEvent.setup()

    render(<UsagePanel dailyImageCap={0} />)
    await screen.findByText("gone")
    await user.click(screen.getByRole("button", { name: "清空台账" }))

    expect(await screen.findByText(/还没有记录/)).toBeTruthy()
  })

  it("draws one bar per day of the window, gaps included", async () => {
    stubLedger([createUsageRecord({ modality: "image", outcome: "succeeded" })])
    const { container } = render(<UsagePanel dailyImageCap={0} />)
    await screen.findByRole("group", { name: "今天 图片" })
    expect(container.querySelectorAll("[title^='2026-']")).toHaveLength(14)
  })
})
