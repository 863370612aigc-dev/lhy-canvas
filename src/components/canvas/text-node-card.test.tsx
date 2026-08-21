/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { useState } from "react"

import { TextNodeCard } from "./text-node-card"

afterEach(cleanup)

describe("TextNodeCard", () => {
  it("uses the shared text shell contract in starter mode", () => {
    render(
      <TextNodeCard
        mode="starter"
        content=""
        modelId="gpt-4.1-mini"
        modelChoices={["gpt-4.1-mini"]}
        onContentChange={vi.fn()}
        onModelChange={vi.fn()}
        onStartWriting={vi.fn()}
        onCreateTextToVideo={vi.fn()}
        onCreateImageToPrompt={vi.fn()}
      />
    )

    const shell = document.querySelector("section[data-node-kind='text']")
    expect(shell?.className).toContain("canvas-node-shell text-node-card")
    expect(screen.getByRole("banner").className).toContain("canvas-node-header")
    expect(document.querySelector(".canvas-node-shell__body .text-node-card__starter")).toBeTruthy()
    expect(document.querySelector(".canvas-node-shell__footer .text-node-card__footer")).toBeTruthy()
  })

  it("uses the shared text shell contract in writing mode", () => {
    render(
      <TextNodeCard
        mode="writing"
        content="正文"
        modelId="gpt-4.1-mini"
        modelChoices={["gpt-4.1-mini"]}
        onContentChange={vi.fn()}
        onModelChange={vi.fn()}
        onStartWriting={vi.fn()}
        onCreateTextToVideo={vi.fn()}
        onCreateImageToPrompt={vi.fn()}
      />
    )

    expect(document.querySelector("section[data-node-kind='text']")).toBeTruthy()
    expect(screen.getByRole("banner").className).toContain("canvas-node-header")
    expect(document.querySelector(".canvas-node-shell__body .text-node-card__writing")).toBeTruthy()
    expect(document.querySelector(".canvas-node-shell__footer")).toBeNull()
  })

  it("starts with three simple workflow choices", async () => {
    const user = userEvent.setup()
    const onStartWriting = vi.fn()
    const onCreateTextToVideo = vi.fn()
    const onCreateImageToPrompt = vi.fn()
    render(
      <TextNodeCard
        mode="starter"
        content=""
        modelId="gpt-4.1-mini"
        modelChoices={["gpt-4.1-mini"]}
        onContentChange={vi.fn()}
        onModelChange={vi.fn()}
        onStartWriting={onStartWriting}
        onCreateTextToVideo={onCreateTextToVideo}
        onCreateImageToPrompt={onCreateImageToPrompt}
      />
    )

    await user.click(screen.getByRole("button", { name: "文生视频" }))
    await user.click(screen.getByRole("button", { name: "图片反推提示词" }))
    await user.click(screen.getByRole("button", { name: "自己编写内容" }))

    expect(onStartWriting).toHaveBeenCalledOnce()
    expect(onCreateTextToVideo).toHaveBeenCalledOnce()
    expect(onCreateImageToPrompt).toHaveBeenCalledOnce()
    expect(screen.queryByText("Prompt → AI Text")).toBeNull()
  })

  it("shows an inline textarea immediately after choosing to write", async () => {
    const user = userEvent.setup()
    const onStartWriting = vi.fn()
    function Harness() {
      const [mode, setMode] = useState<"starter" | "writing">("starter")
      return (
        <TextNodeCard
          mode={mode}
          content=""
          modelId="gpt-4.1-mini"
          modelChoices={["gpt-4.1-mini"]}
          onContentChange={vi.fn()}
          onModelChange={vi.fn()}
          onStartWriting={() => { onStartWriting(); setMode("writing") }}
          onCreateTextToVideo={vi.fn()}
          onCreateImageToPrompt={vi.fn()}
        />
      )
    }
    render(<Harness />)

    await user.click(screen.getByRole("button", { name: "自己编写内容" }))

    expect(onStartWriting).toHaveBeenCalledOnce()
    expect(screen.getByRole("textbox", { name: "文本内容" })).toBeTruthy()
  })

  it("returns to the starter UI when the controlled mode is undone", () => {
    const callbacks = {
      onContentChange: vi.fn(),
      onModelChange: vi.fn(),
      onStartWriting: vi.fn(),
      onCreateTextToVideo: vi.fn(),
      onCreateImageToPrompt: vi.fn(),
    }
    const renderCard = (mode: "starter" | "writing") => (
      <TextNodeCard
        mode={mode}
        content=""
        modelId="gpt-4.1-mini"
        modelChoices={["gpt-4.1-mini"]}
        {...callbacks}
      />
    )
    const { rerender } = render(renderCard("writing"))
    expect(screen.getByRole("textbox", { name: "文本内容" })).toBeTruthy()

    rerender(renderCard("starter"))

    expect(screen.queryByRole("textbox", { name: "文本内容" })).toBeNull()
    expect(screen.getByRole("button", { name: "自己编写内容" })).toBeTruthy()
  })

  it("edits in place and keeps the controlled value when expanding", async () => {
    const user = userEvent.setup()
    const onContentChange = vi.fn()
    const onModelChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState("夜色落在城市上空。")
      return <TextNodeCard
          mode="writing"
          content={value}
          modelId="gpt-4.1-mini"
          modelChoices={["gpt-4.1-mini", "deepseek-chat"]}
          onContentChange={(next) => { onContentChange(next); setValue(next) }}
          onModelChange={onModelChange}
          onStartWriting={vi.fn()}
          onCreateTextToVideo={vi.fn()}
          onCreateImageToPrompt={vi.fn()}
        />
    }
    render(<Harness />)

    expect(screen.getByRole("region", { name: "AI 文本节点" })).toBeTruthy()
    expect(screen.getByRole("textbox", { name: "文本内容" })).toBeTruthy()
    expect(screen.queryByLabelText("放大文本内容")).toBeNull()
    expect(screen.queryByLabelText("文本模型")).toBeNull()
    await user.click(screen.getByRole("button", { name: "放大文本输入框" }))
    fireEvent.change(screen.getByLabelText("放大文本内容"), { target: { value: "新的结果" } })
    expect(onContentChange).toHaveBeenCalledWith("新的结果")

    expect(screen.getByRole("dialog", { name: "放大文本输入框" })).toBeTruthy()
    expect((screen.getByRole("textbox", { name: "放大文本内容" }) as HTMLTextAreaElement).value).toBe("新的结果")
  })

  it("traps Tab focus from the last control back to the first and reverse", async () => {
    const user = userEvent.setup()
    render(<TextNodeCard mode="writing" content="正文" modelId="model" modelChoices={["model"]}
      onContentChange={vi.fn()} onModelChange={vi.fn()} onStartWriting={vi.fn()}
      onCreateTextToVideo={vi.fn()} onCreateImageToPrompt={vi.fn()} />)

    await user.click(screen.getByRole("button", { name: "放大文本输入框" }))
    const closeButton = screen.getByRole("button", { name: "关闭放大文本输入框" })
    const expandedTextarea = screen.getByRole("textbox", { name: "放大文本内容" })
    expandedTextarea.focus()
    await user.tab()
    expect(document.activeElement).toBe(closeButton)

    closeButton.focus()
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(expandedTextarea)
  })

  it("closes the full editor and returns to the compact preview", async () => {
    const user = userEvent.setup()
    render(<TextNodeCard mode="writing" content="正文" modelId="model" modelChoices={["model"]}
      onContentChange={vi.fn()} onModelChange={vi.fn()} onStartWriting={vi.fn()}
      onCreateTextToVideo={vi.fn()} onCreateImageToPrompt={vi.fn()} />)
    await user.click(screen.getByRole("button", { name: "放大文本输入框" }))
    await user.click(screen.getByRole("button", { name: "关闭放大文本输入框" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.getByRole("textbox", { name: "文本内容" })).toBeTruthy()
  })

  it("returns focus to the inline textarea after Escape and repeated close cycles", async () => {
    const user = userEvent.setup()
    render(<TextNodeCard mode="writing" content="正文" modelId="model" modelChoices={["model"]}
      onContentChange={vi.fn()} onModelChange={vi.fn()} onStartWriting={vi.fn()}
      onCreateTextToVideo={vi.fn()} onCreateImageToPrompt={vi.fn()} />)
    const inlineTextarea = screen.getByRole("textbox", { name: "文本内容" })

    await user.dblClick(inlineTextarea)
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.activeElement).toBe(inlineTextarea)

    await user.click(screen.getByRole("button", { name: "放大文本输入框" }))
    await user.click(screen.getByRole("button", { name: "关闭放大文本输入框" }))
    expect(document.activeElement).toBe(inlineTextarea)
  })

  it("opens a full-canvas editor with a usable formatting toolbar", async () => {
    const user = userEvent.setup()
    const onContentChange = vi.fn()
    render(<TextNodeCard mode="writing" content="正文" modelId="model" modelChoices={["model"]}
      onContentChange={onContentChange} onModelChange={vi.fn()} onStartWriting={vi.fn()}
      onCreateTextToVideo={vi.fn()} onCreateImageToPrompt={vi.fn()} />)

    await user.click(screen.getByRole("button", { name: "放大文本输入框" }))
    expect(screen.getByRole("toolbar", { name: "文本格式" })).toBeTruthy()
    expect(screen.getByRole("dialog", { name: "放大文本输入框" }).className).toContain("canvas-editor-overlay--text")
    await user.click(screen.getByRole("button", { name: "一级标题" }))
    expect(onContentChange).toHaveBeenCalledWith("# 正文")
  })

  it("lets the header reach the canvas while controls keep their pointer events", () => {
    const onCanvasPointerDown = vi.fn()
    render(
      <div onPointerDown={onCanvasPointerDown}>
        <TextNodeCard
          mode="writing"
          content=""
          modelId="gpt-4.1-mini"
          modelChoices={["gpt-4.1-mini"]}
          onContentChange={vi.fn()}
          onModelChange={vi.fn()}
          onStartWriting={vi.fn()}
          onCreateTextToVideo={vi.fn()}
          onCreateImageToPrompt={vi.fn()}
        />
      </div>
    )

    fireEvent.pointerDown(screen.getByText("文本节点"))
    expect(onCanvasPointerDown).toHaveBeenCalledTimes(1)
    onCanvasPointerDown.mockClear()
    fireEvent.pointerDown(screen.getByRole("textbox", { name: "文本内容" }))
    expect(onCanvasPointerDown).not.toHaveBeenCalled()
    const expandIcon = screen.getByRole("button", { name: "放大文本输入框" }).querySelector("svg")
    expect(expandIcon).toBeTruthy()
    fireEvent.pointerDown(expandIcon as SVGElement)
    expect(onCanvasPointerDown).not.toHaveBeenCalled()
  })

  it("reports lower-right drag distance for resizing the text node", () => {
    const onResize = vi.fn()
    render(<TextNodeCard mode="writing" content="正文" modelId="model" modelChoices={["model"]}
      onContentChange={vi.fn()} onModelChange={vi.fn()} onStartWriting={vi.fn()}
      onCreateTextToVideo={vi.fn()} onCreateImageToPrompt={vi.fn()} onResize={onResize} />)

    const resizeHandle = screen.getByRole("button", { name: "调整文本节点大小" })
    expect(resizeHandle.className).toContain("canvas-node-resize-handle")
    fireEvent.pointerDown(resizeHandle, {
      clientX: 100,
      clientY: 120,
    })
    fireEvent.pointerMove(window, { clientX: 144, clientY: 156 })
    fireEvent.pointerUp(window)

    expect(onResize).toHaveBeenLastCalledWith({ x: 44, y: 36 })
  })

  it("uses compact and expanded arrow-key resize increments", () => {
    const onResize = vi.fn()
    render(<TextNodeCard mode="writing" content="正文" modelId="model" modelChoices={["model"]}
      onContentChange={vi.fn()} onModelChange={vi.fn()} onStartWriting={vi.fn()}
      onCreateTextToVideo={vi.fn()} onCreateImageToPrompt={vi.fn()} onResize={onResize} />)

    const resizeHandle = screen.getByRole("button", { name: "调整文本节点大小" })
    fireEvent.keyDown(resizeHandle, { key: "ArrowRight" })
    fireEvent.keyDown(resizeHandle, { key: "ArrowDown", shiftKey: true })

    expect(onResize).toHaveBeenNthCalledWith(1, { x: 12, y: 0 })
    expect(onResize).toHaveBeenNthCalledWith(2, { x: 0, y: 40 })
  })
})
