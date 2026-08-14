/** @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CanvasAgentReopenHandle } from "./canvas-agent-reopen-handle"

afterEach(cleanup)

describe("CanvasAgentReopenHandle", () => {
  it("stays hidden while the panel is open", () => {
    render(<CanvasAgentReopenHandle visible={false} label="画布 Agent" onOpen={vi.fn()} />)
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("offers a labelled control once the panel is collapsed", () => {
    render(<CanvasAgentReopenHandle visible label="画布 Agent" onOpen={vi.fn()} />)
    const button = screen.getByRole("button", { name: "展开画布 Agent" })
    expect(button.getAttribute("title")).toBe("展开画布 Agent")
  })

  it("reopens the panel when activated by pointer", async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    render(<CanvasAgentReopenHandle visible label="画布 Agent" onOpen={onOpen} />)
    await user.click(screen.getByRole("button", { name: "展开画布 Agent" }))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it("reopens the panel from the keyboard", async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    render(<CanvasAgentReopenHandle visible label="画布 Agent" onOpen={onOpen} />)
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "展开画布 Agent" }))
    await user.keyboard("{Enter}")
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it("reflects the assistant name it was given", () => {
    render(<CanvasAgentReopenHandle visible label="Codex" onOpen={vi.fn()} />)
    expect(screen.getByRole("button", { name: "展开Codex" })).toBeTruthy()
  })

  it("carries the docked handle class so it stays pinned to the window edge", () => {
    render(<CanvasAgentReopenHandle visible label="画布 Agent" onOpen={vi.fn()} />)
    expect(screen.getByRole("button").className).toContain("canvas-agent-reopen-handle")
  })
})
