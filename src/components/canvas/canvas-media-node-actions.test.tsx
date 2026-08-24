/** @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CanvasMediaNodeActions } from "./canvas-media-node-actions"
import { MEDIA_NODE_ACTION_COMING_SOON } from "@/lib/canvas/media-node-actions"

afterEach(cleanup)

function renderActions(overrides: Partial<Parameters<typeof CanvasMediaNodeActions>[0]> = {}) {
  const onAction = vi.fn()
  const utils = render(
    <CanvasMediaNodeActions
      kind="image"
      nodeBounds={{ x: 400, y: 300, w: 500, h: 280 }}
      viewportWidth={1280}
      viewportHeight={800}
      onAction={onAction}
      {...overrides}
    />
  )
  return { onAction, ...utils }
}

function buttonFor(name: string) {
  return screen.getByRole("button", { name: new RegExp(name) }) as HTMLButtonElement
}

describe("CanvasMediaNodeActions", () => {
  it("runs the download action, which is the one wired today", async () => {
    const { onAction } = renderActions()

    const download = buttonFor("下载原图")
    expect(download.disabled).toBe(false)
    await userEvent.click(download)

    expect(onAction).toHaveBeenCalledWith("download")
  })

  it("shows the actions still being built without letting them be clicked", async () => {
    const { onAction } = renderActions()

    const upscale = buttonFor("高清放大")
    expect(upscale.disabled).toBe(true)
    expect(upscale.getAttribute("title")).toContain(MEDIA_NODE_ACTION_COMING_SOON)

    await userEvent.click(upscale)
    expect(onAction).not.toHaveBeenCalled()
  })

  it("offers the video node its own actions", () => {
    renderActions({ kind: "video" })

    expect(buttonFor("下载原视频")).toBeTruthy()
    expect(buttonFor("抽取帧")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /宫格切分/ })).toBeNull()
  })

  it("names the toolbar for the medium so a screen reader can tell two nodes apart", () => {
    const { rerender } = renderActions()
    expect(screen.getByRole("toolbar", { name: "图片节点操作" })).toBeTruthy()

    rerender(
      <CanvasMediaNodeActions
        kind="video"
        nodeBounds={{ x: 400, y: 300, w: 500, h: 280 }}
        viewportWidth={1280}
        viewportHeight={800}
        onAction={vi.fn()}
      />
    )
    expect(screen.getByRole("toolbar", { name: "视频节点操作" })).toBeTruthy()
  })

  it("sits above the node, and below it when there is no room above", () => {
    const { rerender } = renderActions()
    expect(screen.getByRole("toolbar").getAttribute("data-placement")).toBe("above")

    rerender(
      <CanvasMediaNodeActions
        kind="image"
        nodeBounds={{ x: 400, y: 10, w: 500, h: 280 }}
        viewportWidth={1280}
        viewportHeight={800}
        onAction={vi.fn()}
      />
    )
    expect(screen.getByRole("toolbar").getAttribute("data-placement")).toBe("below")
  })

  it("keeps canvas pointer handlers from stealing a click on the bar", () => {
    renderActions()
    const toolbar = screen.getByRole("toolbar")

    const event = new PointerEvent("pointerdown", { bubbles: true, cancelable: true })
    const bubbled = vi.fn()
    document.addEventListener("pointerdown", bubbled)
    toolbar.dispatchEvent(event)
    document.removeEventListener("pointerdown", bubbled)

    expect(bubbled).not.toHaveBeenCalled()
  })
})
