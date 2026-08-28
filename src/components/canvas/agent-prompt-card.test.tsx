/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AgentPromptCard } from "./agent-prompt-card"

afterEach(cleanup)

describe("AgentPromptCard", () => {
  it("opens an inline editor on double click and commits with Ctrl+Enter", async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()
    render(<AgentPromptCard content="# 标题\n正文" onCommit={onCommit} />)

    await user.dblClick(screen.getByRole("article", { name: "Agent 画布文本" }))
    const editor = screen.getByRole("textbox", { name: "编辑 Agent 画布文本" })
    fireEvent.change(editor, { target: { value: "修改后的正文" } })
    await user.keyboard("{Control>}{Enter}{/Control}")

    expect(onCommit).toHaveBeenCalledWith("修改后的正文")
    expect(screen.queryByRole("textbox")).toBeNull()
  })

  it("cancels with Escape and exposes a resize handle", async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()
    const onResize = vi.fn()
    render(<AgentPromptCard content="原文" onCommit={onCommit} onResize={onResize} />)

    await user.dblClick(screen.getByRole("article", { name: "Agent 画布文本" }))
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "不保存" } })
    await user.keyboard("{Escape}")
    expect(onCommit).not.toHaveBeenCalled()

    fireEvent.keyDown(screen.getByRole("button", { name: "调整 Agent 文本框大小" }), {
      key: "ArrowRight",
    })
    expect(onResize).toHaveBeenCalledWith({ x: 12, y: 0 })
  })
})
