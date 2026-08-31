/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { CanvasGenerationStatusOverlay } from "./canvas-generation-status-overlay"

const bounds = { x: 0, y: 0, w: 400, h: 300 }

beforeEach(() => {
  // jsdom has no matchMedia; the overlay reads it for reduced motion.
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  })
})

afterEach(cleanup)

describe("canvas generation status overlay", () => {
  it("offers no way to stop a run that cannot be stopped", () => {
    // An Agent-owned run is driven from the task list; showing a dead cancel
    // button here would promise something this overlay cannot deliver.
    render(<CanvasGenerationStatusOverlay bounds={bounds} label="正在生成图片" />)
    expect(screen.queryByRole("button", { name: "取消生成" })).toBeNull()
  })

  it("stops the run when the user asks", async () => {
    const onCancel = vi.fn()
    const user = userEvent.setup()
    render(
      <CanvasGenerationStatusOverlay bounds={bounds} label="正在生成图片" onCancel={onCancel} />
    )
    await user.click(screen.getByRole("button", { name: "取消生成" }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it("keeps the cancel reachable in the scan-light effect too", async () => {
    // Annotation edits use scan-light; they are the longest runs and the ones
    // most likely to be abandoned.
    const onCancel = vi.fn()
    const user = userEvent.setup()
    render(
      <CanvasGenerationStatusOverlay
        bounds={bounds}
        label="正在生成新版本"
        effect="scan-light"
        onCancel={onCancel}
      />
    )
    await user.click(screen.getByRole("button", { name: "取消生成" }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it("still announces what is running", () => {
    // Adding the cancel button must not cost the live region its label.
    render(
      <CanvasGenerationStatusOverlay bounds={bounds} label="正在整合多个标注" onCancel={vi.fn()} />
    )
    const live = document.querySelector('[aria-live="polite"]')
    expect(live?.getAttribute("aria-label")).toBe("正在整合多个标注")
  })
})
