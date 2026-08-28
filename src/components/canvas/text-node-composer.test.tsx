/** @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  TEXT_COMPOSER_PLACEHOLDER,
  TEXT_REVISION_PLACEHOLDER,
  TextNodeComposer,
} from "./text-node-composer"

beforeEach(() => {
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

const renderComposer = (
  overrides: Partial<Parameters<typeof TextNodeComposer>[0]> = {}
) => {
  const onGenerate = vi.fn()
  const onPromptChange = vi.fn()
  render(
    <TextNodeComposer
      x={20}
      y={40}
      prompt=""
      status="idle"
      modelId="gpt-4.1-mini"
      onPromptChange={onPromptChange}
      onGenerate={onGenerate}
      {...overrides}
    />
  )
  return { onGenerate, onPromptChange }
}

describe("TextNodeComposer", () => {
  it("invites the story the node is meant to hold", () => {
    renderComposer()

    expect(screen.getByPlaceholderText(TEXT_COMPOSER_PLACEHOLDER)).toBeTruthy()
  })

  it("will not run on an empty node with nothing linked to it", () => {
    renderComposer()

    expect((screen.getByRole("button", { name: "生成文本" }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("runs once there is something to expand", async () => {
    const user = userEvent.setup()
    const { onGenerate } = renderComposer({ prompt: "一个机器人在屋顶看星星" })

    await user.click(screen.getByRole("button", { name: "生成文本" }))
    expect(onGenerate).toHaveBeenCalled()
  })

  it("treats a linked node as enough input on its own", () => {
    renderComposer({
      linkedTextSources: [{ id: "text-1", excerpt: "既定设定", state: "fresh" }],
    })

    expect((screen.getByRole("button", { name: "生成文本" }) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByLabelText("本次生成引用的内容")).toBeTruthy()
  })

  it("shows the current result as a live chip without duplicating it into the revision field", () => {
    const props = {
      x: 20,
      y: 40,
      prompt: "",
      status: "idle" as const,
      modelId: "gpt-4.1-mini",
      currentContent: "当前结果",
      onPromptChange: vi.fn(),
      onGenerate: vi.fn(),
    }
    const { rerender } = render(<TextNodeComposer {...props} />)

    expect(screen.getByTitle("1. 当前文本 · 当前结果")).toBeTruthy()
    expect((screen.getByRole("textbox", { name: "文本 Prompt" }) as HTMLTextAreaElement).value).toBe("")
    expect(screen.getByPlaceholderText(TEXT_REVISION_PLACEHOLDER)).toBeTruthy()
    expect((screen.getByRole("button", { name: "生成文本" }) as HTMLButtonElement).disabled).toBe(true)

    rerender(<TextNodeComposer {...props} currentContent="手动修改后的正文" />)
    expect(screen.getByTitle("1. 当前文本 · 手动修改后的正文")).toBeTruthy()
  })

  it("uses a LibTV-style model menu with names and capability descriptions", async () => {
    const user = userEvent.setup()
    const onModelChange = vi.fn()
    renderComposer({
      modelId: "gpt-4.1-mini",
      availableModels: ["gpt-4.1-mini", "deepseek-chat"],
      onModelChange,
    })

    const picker = screen.getByRole("combobox", { name: "文本节点模型" })
    expect(picker.tagName).toBe("BUTTON")
    await user.click(picker)
    expect(screen.getByRole("listbox", { name: "文本节点模型" })).toBeTruthy()
    expect(screen.getAllByText("文本生成").length).toBeGreaterThan(0)
    await user.keyboard("{ArrowDown}{Enter}")
    expect(onModelChange).toHaveBeenCalledWith("deepseek-chat")
  })

  it("blocks a second run while one is in flight", () => {
    renderComposer({ prompt: "写点什么", status: "generating", statusDetail: "正在生成文本…" })

    expect((screen.getByRole("button", { name: "生成文本" }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole("status").textContent).toBe("正在生成文本…")
  })

  it("shows a failure where the prompt is, not in a toast that scrolls away", () => {
    renderComposer({ prompt: "写点什么", status: "error", statusDetail: "文本模型未配置" })

    expect(screen.getByRole("status").className).toContain("is-missing")
  })
})
