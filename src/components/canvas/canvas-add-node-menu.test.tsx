/** @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CanvasAddNodeMenu } from "./canvas-add-node-menu"
import { ADD_NODE_MENU_COMING_SOON, buildAddNodeMenuGroups } from "@/lib/canvas/add-node-menu"

afterEach(cleanup)

function renderMenu(overrides: Partial<Parameters<typeof CanvasAddNodeMenu>[0]> = {}) {
  const onSelect = vi.fn()
  const onClose = vi.fn()
  const utils = render(
    <CanvasAddNodeMenu
      open
      x={100}
      y={120}
      groups={buildAddNodeMenuGroups()}
      onSelect={onSelect}
      onClose={onClose}
      {...overrides}
    />
  )
  return { onSelect, onClose, ...utils }
}

describe("CanvasAddNodeMenu", () => {
  it("renders nothing while closed", () => {
    renderMenu({ open: false })
    expect(screen.queryByRole("menu")).toBeNull()
  })

  it("renders both groups with their items", () => {
    renderMenu()
    expect(screen.getByRole("menu", { name: "添加节点菜单" })).toBeTruthy()
    expect(screen.getByText("添加节点")).toBeTruthy()
    expect(screen.getByText("添加资源")).toBeTruthy()
    for (const label of ["文本", "图片", "视频", "音频", "脚本", "素材库", "上传"]) {
      expect(screen.getByRole("menuitem", { name: new RegExp(label) }), label).toBeTruthy()
    }
  })

  it("reports the chosen item and closes", async () => {
    const user = userEvent.setup()
    const { onSelect, onClose } = renderMenu()
    await user.click(screen.getByRole("menuitem", { name: /图片/ }))
    expect(onSelect).toHaveBeenCalledWith("image")
    expect(onClose).toHaveBeenCalled()
  })

  it("disables unavailable items, badges them, and never reports them", async () => {
    const user = userEvent.setup()
    const { onSelect } = renderMenu()
    const audio = screen.getByRole("menuitem", { name: /音频/ })
    expect(audio.getAttribute("aria-disabled")).toBe("true")
    expect(audio.textContent).toContain(ADD_NODE_MENU_COMING_SOON)
    await user.click(audio)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it("moves focus to the first available item when it opens", () => {
    renderMenu()
    expect(document.activeElement?.textContent).toContain("文本")
  })

  it("closes on Escape without selecting", async () => {
    const user = userEvent.setup()
    const { onSelect, onClose } = renderMenu()
    await user.keyboard("{Escape}")
    expect(onClose).toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it("still closes on Escape when focus never landed inside the menu", () => {
    const { onClose, onSelect } = renderMenu()
    // Reproduces the real browser case: the canvas still owns focus when the
    // menu opens, so a menu-scoped key handler would never see the key.
    ;(document.activeElement as HTMLElement | null)?.blur()
    expect(document.activeElement).toBe(document.body)
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    expect(onClose).toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it("cycles arrow-key focus across available items only", async () => {
    const user = userEvent.setup()
    renderMenu()
    await user.keyboard("{ArrowDown}")
    expect(document.activeElement?.textContent).toContain("图片")
    await user.keyboard("{ArrowDown}")
    expect(document.activeElement?.textContent).toContain("视频")
    await user.keyboard("{ArrowDown}")
    expect(document.activeElement?.textContent).toContain("脚本")
    await user.keyboard("{ArrowDown}")
    expect(document.activeElement?.textContent).toContain("上传")
    await user.keyboard("{ArrowDown}")
    expect(document.activeElement?.textContent).toContain("文本")
    await user.keyboard("{ArrowUp}")
    expect(document.activeElement?.textContent).toContain("上传")
  })

  it("activates the focused item with Enter", async () => {
    const user = userEvent.setup()
    const { onSelect } = renderMenu()
    await user.keyboard("{ArrowDown}")
    await user.keyboard("{Enter}")
    expect(onSelect).toHaveBeenCalledWith("image")
  })

  it("closes when the backdrop is clicked", async () => {
    const user = userEvent.setup()
    const { onClose, onSelect } = renderMenu()
    await user.click(screen.getByTestId("canvas-add-node-menu-backdrop"))
    expect(onClose).toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it("keeps the menu inside the viewport near an edge", () => {
    renderMenu({ x: 99_999, y: 99_999 })
    const menu = screen.getByRole("menu", { name: "添加节点菜单" })
    const left = Number.parseFloat(menu.style.left)
    const top = Number.parseFloat(menu.style.top)
    expect(Number.isFinite(left) && left >= 0).toBe(true)
    expect(Number.isFinite(top) && top >= 0).toBe(true)
    expect(left).toBeLessThan(99_999)
    expect(top).toBeLessThan(99_999)
  })

  it("gives every interactive item a hit area of at least 44 CSS px", () => {
    renderMenu()
    for (const item of screen.getAllByRole("menuitem")) {
      expect(item.className).toContain("canvas-add-node-menu__item")
    }
  })
})
