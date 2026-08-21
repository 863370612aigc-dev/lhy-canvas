/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CanvasMediaNodeChrome, CanvasMediaNodeOverlay } from "./canvas-media-node-chrome"

afterEach(cleanup)

describe("CanvasMediaNodeChrome", () => {
  it.each([
    { kind: "image" as const, title: "图片节点" },
    { kind: "video" as const, title: "视频节点" },
  ])("renders the shared header for $kind", ({ kind, title }) => {
    render(
      <CanvasMediaNodeChrome
        kind={kind}
        isEmpty
        dataState="fresh"
        inputCount={0}
      />
    )

    expect(screen.queryByRole("banner")).toBeNull()
    expect(screen.getByText(title)).toBeTruthy()
    expect(screen.getByText("等待 Prompt")).toBeTruthy()
    expect(document.querySelector(".canvas-media-node-chrome")?.getAttribute("data-node-kind")).toBe(kind)
  })

  it("shows a blocking missing-input status", () => {
    render(
      <CanvasMediaNodeChrome
        kind="video"
        isEmpty={false}
        dataState="missing"
        inputCount={1}
      />
    )

    expect(
      screen.getByRole("status", { name: "上游引用缺失" }).getAttribute("data-status-tone")
    ).toBe("error")
  })

  it("describes a generated image result without a status", () => {
    render(
      <CanvasMediaNodeChrome
        kind="image"
        isEmpty={false}
        dataState="fresh"
        inputCount={0}
      />
    )

    expect(screen.getByText("图片节点")).toBeTruthy()
    expect(screen.getByText("生成结果")).toBeTruthy()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("shows connected upstream references when fresh input exists", () => {
    render(
      <CanvasMediaNodeChrome
        kind="video"
        isEmpty={false}
        dataState="fresh"
        inputCount={2}
      />
    )

    expect(screen.getByRole("status", { name: "2 个上游引用" }).getAttribute("data-status-tone")).toBe(
      "connected"
    )
  })

  it.each([
    { isEmpty: true, label: "上游已更新 · 待生成" },
    { isEmpty: false, label: "上游已更新 · 待重跑" },
  ])("shows stale status for $label", ({ isEmpty, label }) => {
    render(
      <CanvasMediaNodeChrome
        kind="image"
        isEmpty={isEmpty}
        dataState="stale"
        inputCount={0}
      />
    )

    expect(screen.getByRole("status", { name: label }).getAttribute("data-status-tone")).toBe("stale")
  })

  it("does not render or copy media elements", () => {
    const { container } = render(
      <CanvasMediaNodeChrome
        kind="video"
        isEmpty={false}
        dataState="fresh"
        inputCount={1}
      />
    )

    expect(container.querySelector("img, video")).toBeNull()
  })

  it("renders a full-size passive overlay without interactive controls", () => {
    const { container } = render(
      <CanvasMediaNodeOverlay
        bounds={{ x: 18, y: 24, w: 320, h: 240 }}
        kind="image"
        isEmpty
        dataState="fresh"
        inputCount={0}
        zoom={0.25}
      />
    )

    const overlay = container.querySelector<HTMLDivElement>(".canvas-media-node-chrome-layer")
    expect(overlay).toBeTruthy()
    expect(overlay?.style.left).toBe("18px")
    expect(overlay?.style.top).toBe("24px")
    expect(overlay?.style.width).toBe("320px")
    expect(overlay?.style.height).toBe("240px")
    const scaledChrome = overlay?.querySelector<HTMLDivElement>(".canvas-media-node-chrome-scale")
    expect(scaledChrome?.style.width).toBe("400%")
    expect(scaledChrome?.style.height).toBe("400%")
    expect(scaledChrome?.style.transform).toBe("scale(0.25)")
    expect(overlay?.querySelector("[data-canvas-node-drag-handle]")).toBeNull()
    expect(overlay?.querySelector("button, input, textarea, select")).toBeNull()
    expect(overlay?.querySelector("img, video")).toBeNull()
  })

  it("renders a resize handle and reports its pointer delta when enabled", () => {
    const onResize = vi.fn()
    render(
      <CanvasMediaNodeOverlay
        bounds={{ x: 18, y: 24, w: 320, h: 240 }}
        kind="image"
        isEmpty
        dataState="fresh"
        inputCount={0}
        zoom={0.25}
        onResize={onResize}
      />
    )

    const resizeHandle = screen.getByRole("button", { name: "调整图片节点大小" })
    expect(resizeHandle.className).toContain("canvas-node-resize-handle")
    expect(resizeHandle.closest(".canvas-media-node-chrome-scale")).toBeNull()
    fireEvent.pointerDown(resizeHandle, {
      clientX: 100,
      clientY: 120,
    })
    fireEvent.pointerMove(window, { clientX: 144, clientY: 156 })
    fireEvent.pointerUp(window)

    expect(onResize).toHaveBeenLastCalledWith({ x: 44, y: 36 })
    expect(document.querySelector(".canvas-media-node-chrome-layer")?.className).toContain(
      "canvas-media-node-chrome-layer"
    )
  })
})
