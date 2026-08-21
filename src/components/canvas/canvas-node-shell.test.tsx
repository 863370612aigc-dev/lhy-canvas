/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { PointerEvent } from "react"

import {
  CANVAS_NODE_INTERACTIVE_SELECTOR,
  CanvasNodeHeader,
  CanvasNodeShell,
} from "./canvas-node-shell"

afterEach(cleanup)

describe("CanvasNodeShell", () => {
  it("renders typed node slots with the node kind on the section", () => {
    render(
      <CanvasNodeShell
        kind="image"
        header={<CanvasNodeHeader icon={<span aria-hidden="true">◇</span>} title="图片节点" />}
        body={<p>预览</p>}
        footer={<span>图片模型</span>}
      />
    )

    expect(document.querySelector("section[data-node-kind='image']")).toBeTruthy()
    expect(screen.getByRole("banner").getAttribute("data-canvas-node-drag-handle")).toBe("true")
    expect(screen.getByText("预览")).toBeTruthy()
    expect(screen.getByText("图片模型")).toBeTruthy()
  })

  it("merges a caller class with the shared shell class", () => {
    render(
      <CanvasNodeShell
        kind="text"
        className="text-node-card is-writing"
        header={<CanvasNodeHeader title="文本节点" />}
        body={<span>正文</span>}
      />
    )

    expect(document.querySelector("section.canvas-node-shell.text-node-card.is-writing")).toBeTruthy()
  })

  it("exposes status semantics and header actions", () => {
    render(
      <CanvasNodeShell
        kind="script"
        header={
          <CanvasNodeHeader
            icon={<span aria-hidden="true">▣</span>}
            title="脚本节点"
            subtitle="故事 → 分镜"
            status={{ label: "已连接", tone: "connected" }}
            actions={<button type="button">展开</button>}
          />
        }
        body={<span>内容</span>}
      />
    )

    expect(screen.getByText("脚本节点")).toBeTruthy()
    expect(screen.getByText("故事 → 分镜")).toBeTruthy()
    expect(screen.getByRole("status", { name: "已连接" }).getAttribute("data-status-tone")).toBe("connected")
    expect(screen.getByRole("button", { name: "展开" })).toBeTruthy()
  })

  it("keeps header semantics by default and supports a non-banner chrome wrapper", () => {
    const { rerender } = render(<CanvasNodeHeader title="默认标题" />)

    expect(screen.getByRole("banner")).toBeTruthy()

    rerender(<CanvasNodeHeader as="div" dragHandle={false} title="媒体标题" />)

    expect(screen.queryByRole("banner")).toBeNull()
    expect(document.querySelector("[data-canvas-node-drag-handle]")).toBeNull()
  })

  it("lets header surface pointer input while stopping interactive pointer and key input", () => {
    const onCanvasPointerDown = vi.fn()
    const onCanvasKeyDown = vi.fn()
    render(
      <div onPointerDown={onCanvasPointerDown} onKeyDown={onCanvasKeyDown}>
        <CanvasNodeShell
          kind="text"
          header={<CanvasNodeHeader icon={<span />} title="文本节点" actions={<button type="button">操作</button>} />}
          body={
            <div>
              <input aria-label="内容" />
              <div data-canvas-node-interactive role="button" tabIndex={0}>交互区</div>
            </div>
          }
        />
      </div>
    )

    fireEvent.pointerDown(screen.getByText("文本节点"))
    expect(onCanvasPointerDown).toHaveBeenCalledTimes(1)

    onCanvasPointerDown.mockClear()
    fireEvent.pointerDown(screen.getByRole("button", { name: "操作" }))
    fireEvent.pointerDown(screen.getByRole("textbox", { name: "内容" }))
    expect(onCanvasPointerDown).not.toHaveBeenCalled()

    fireEvent.keyDown(screen.getByRole("button", { name: "操作" }), { key: "Enter" })
    fireEvent.keyDown(screen.getByRole("textbox", { name: "内容" }), { key: "a" })
    fireEvent.keyDown(screen.getByRole("button", { name: "交互区" }), { key: "Enter" })
    expect(onCanvasKeyDown).not.toHaveBeenCalled()
  })

  it("uses the shared selector for body inputs, actions, and footer controls", () => {
    const onCanvasSelect = vi.fn()
    const onCanvasPointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
      if (event.target instanceof Element && event.target.closest(CANVAS_NODE_INTERACTIVE_SELECTOR)) return
      onCanvasSelect()
    }
    render(
      <div onPointerDownCapture={onCanvasPointerDownCapture}>
        <CanvasNodeShell
          kind="video"
          header={<CanvasNodeHeader title="视频节点" actions={<button type="button">动作</button>} />}
          body={<input aria-label="正文输入" />}
          footer={<button type="button">页脚控制</button>}
        />
      </div>
    )

    fireEvent.pointerDown(screen.getByRole("button", { name: "动作" }))
    fireEvent.pointerDown(screen.getByRole("textbox", { name: "正文输入" }))
    fireEvent.pointerDown(screen.getByRole("button", { name: "页脚控制" }))
    expect(onCanvasSelect).not.toHaveBeenCalled()

    fireEvent.pointerDown(screen.getByText("视频节点"))
    expect(onCanvasSelect).toHaveBeenCalledOnce()
  })

  it("omits false slots while preserving zero-valued slots", () => {
    const { rerender } = render(
      <CanvasNodeShell
        kind="text"
        header={<CanvasNodeHeader title="文本节点" icon={false} subtitle={false} status={null} actions={false} />}
        body={<span>正文</span>}
        footer={false}
      />
    )

    expect(document.querySelector(".canvas-node-header__icon")).toBeNull()
    expect(document.querySelector(".canvas-node-header__subtitle")).toBeNull()
    expect(document.querySelector(".canvas-node-header__status")).toBeNull()
    expect(document.querySelector(".canvas-node-header__actions")).toBeNull()
    expect(document.querySelector(".canvas-node-shell__footer")).toBeNull()

    rerender(
      <CanvasNodeShell
        kind="text"
        header={<CanvasNodeHeader title="文本节点" icon={0} subtitle={0} actions={0} />}
        body={<span>正文</span>}
        footer={0}
      />
    )

    expect(document.querySelector(".canvas-node-header__icon")?.textContent).toBe("0")
    expect(document.querySelector(".canvas-node-header__subtitle")?.textContent).toBe("0")
    expect(document.querySelector(".canvas-node-header__actions")?.textContent).toBe("0")
    expect(document.querySelector(".canvas-node-shell__footer")?.textContent).toBe("0")
  })
})
