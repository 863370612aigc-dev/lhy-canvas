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

  it("uses the real logo, supports double-click rename, and keeps project actions out of the canvas menu", async () => {
    const user = userEvent.setup()
    const onProjectNameChange = vi.fn()
    const onCanvasChange = vi.fn()
    const onAddCanvas = vi.fn()
    render(<CanvasProjectHeader projectName="我的项目" canvasName="画布 1" canvases={["画布 1", "画布 2"]} onProjectNameChange={onProjectNameChange} onCanvasChange={onCanvasChange} onAddCanvas={onAddCanvas} onBackHome={vi.fn()} onAllProjects={vi.fn()} onCreateProject={vi.fn()} />)
    expect(screen.getByRole("img", { name: "LHY Canvas" })).toBeTruthy()
    fireEvent.doubleClick(screen.getByText("我的项目"))
    const input = screen.getByRole("textbox", { name: "项目名称" })
    fireEvent.change(input, { target: { value: "新项目" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(onProjectNameChange).toHaveBeenCalledWith("新项目")
    await user.click(screen.getByRole("button", { name: "画布菜单" }))
    expect(screen.getByRole("menu", { name: "画布" })).toBeTruthy()
    expect(screen.queryByRole("menuitem", { name: "回到主页" })).toBeNull()
    expect(screen.queryByRole("menuitem", { name: "全部项目" })).toBeNull()
    expect(screen.queryByRole("menuitem", { name: "创建新项目" })).toBeNull()
    await user.click(screen.getByRole("menuitem", { name: "画布 2" }))
    expect(onCanvasChange).toHaveBeenCalledWith("画布 2")
    await user.click(screen.getByRole("button", { name: "画布菜单" }))
    await user.click(screen.getByRole("button", { name: "新增画布" }))
    expect(onAddCanvas).toHaveBeenCalledOnce()
  })

  it("opens project navigation from its own header-level trigger", async () => {
    const user = userEvent.setup()
    const onBackHome = vi.fn()
    const onAllProjects = vi.fn()
    const onCreateProject = vi.fn()
    render(<CanvasProjectHeader projectName="我的项目" canvasName="画布 1" canvases={["画布 1"]} onProjectNameChange={vi.fn()} onCanvasChange={vi.fn()} onAddCanvas={vi.fn()} onBackHome={onBackHome} onAllProjects={onAllProjects} onCreateProject={onCreateProject} />)

    await user.click(screen.getByRole("button", { name: "项目菜单" }))
    expect(screen.getByRole("menu", { name: "项目" })).toBeTruthy()
    expect(screen.queryByRole("menuitem", { name: "画布 1" })).toBeNull()
    expect(screen.queryByRole("button", { name: "新增画布" })).toBeNull()

    await user.click(screen.getByRole("menuitem", { name: "回到主页" }))
    expect(onBackHome).toHaveBeenCalledOnce()
  })
})
