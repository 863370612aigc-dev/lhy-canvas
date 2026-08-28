/** @vitest-environment jsdom */

import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CanvasConnectorMenu } from "./canvas-connector-menu"

afterEach(cleanup)

const renderMenu = (overrides: Partial<Parameters<typeof CanvasConnectorMenu>[0]> = {}) => {
  const onSelect = vi.fn()
  render(
    <CanvasConnectorMenu
      x={400}
      y={300}
      sourceKind="text"
      onSelect={onSelect}
      {...overrides}
    />
  )
  return { onSelect }
}

describe("CanvasConnectorMenu", () => {
  it("lists every planned target, not just the ones that work", () => {
    renderMenu()

    const menu = screen.getByRole("menu", { name: "引用节点生成菜单" })
    const labels = within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent)

    expect(labels[0]).toContain("文本")
    expect(labels.some((label) => label?.includes("导演台"))).toBe(true)
    expect(labels.some((label) => label?.includes("参考节点"))).toBe(true)
  })

  it("creates the node when a wired target is chosen", async () => {
    const user = userEvent.setup()
    const { onSelect } = renderMenu()

    await user.click(screen.getByRole("menuitem", { name: /^图片/ }))
    expect(onSelect).toHaveBeenCalledWith("image")
  })

  it("does nothing when a planned target is clicked", async () => {
    const user = userEvent.setup()
    const { onSelect } = renderMenu()

    await user.click(screen.getByRole("menuitem", { name: /^导演台/ }))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it("asks which kind of script before creating one", async () => {
    const user = userEvent.setup()
    const { onSelect } = renderMenu()

    await user.click(screen.getByRole("menuitem", { name: /^脚本/ }))
    expect(onSelect).not.toHaveBeenCalled()

    const submenu = screen.getByRole("menu", { name: "脚本类型" })
    await user.click(within(submenu).getByRole("menuitem", { name: /分镜脚本/ }))
    expect(onSelect).toHaveBeenCalledWith("script", "storyboard")
  })

  it("keeps a video-only target off for a text source", () => {
    renderMenu({ sourceKind: "text" })

    expect(
      screen.getByRole("menuitem", { name: /逐帧拉片/ }).getAttribute("aria-disabled")
    ).toBe("true")
  })
})
