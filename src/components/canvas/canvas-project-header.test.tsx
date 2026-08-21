/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CanvasProjectHeader } from "./canvas-project-header"

afterEach(cleanup)

describe("CanvasProjectHeader", () => {
  it("enters project-name editing on a single click", async () => {
    const user = userEvent.setup()
    render(<CanvasProjectHeader projectName="我的项目" canvasName="画布 1" canvases={["画布 1"]} onProjectNameChange={vi.fn()} onCanvasChange={vi.fn()} onAddCanvas={vi.fn()} />)

    await user.click(screen.getByRole("button", { name: "重命名项目：我的项目" }))

    expect(screen.getByRole("textbox", { name: "项目名称" })).toBeTruthy()
  })

  it("uses the real logo, supports double-click rename, and exposes the canvas menu", async () => {
    const user = userEvent.setup()
    const onProjectNameChange = vi.fn()
    const onCanvasChange = vi.fn()
    const onAddCanvas = vi.fn()
    render(<CanvasProjectHeader projectName="我的项目" canvasName="画布 1" canvases={["画布 1", "画布 2"]} onProjectNameChange={onProjectNameChange} onCanvasChange={onCanvasChange} onAddCanvas={onAddCanvas} />)
    expect(screen.getByRole("img", { name: "LHY Canvas" })).toBeTruthy()
    fireEvent.doubleClick(screen.getByText("我的项目"))
    const input = screen.getByRole("textbox", { name: "项目名称" })
    fireEvent.change(input, { target: { value: "新项目" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(onProjectNameChange).toHaveBeenCalledWith("新项目")
    await user.click(screen.getByRole("button", { name: "项目与画布" }))
    expect(screen.getByRole("menu", { name: "画布" })).toBeTruthy()
    await user.click(screen.getByRole("menuitem", { name: "画布 2" }))
    expect(onCanvasChange).toHaveBeenCalledWith("画布 2")
    await user.click(screen.getByRole("button", { name: "新增画布" }))
    expect(onAddCanvas).toHaveBeenCalledOnce()
  })
})
