/** @vitest-environment jsdom */

import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ProjectHome } from "./project-home"

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))

afterEach(() => {
  cleanup()
  push.mockReset()
  vi.restoreAllMocks()
})

describe("ProjectHome", () => {
  it("shows project cards and creates a new project", async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json([
        { id: "legacy", name: "原有画布", persistenceKey: "asui-ai-image-canvas-v1", legacy: true, createdAt: "2026-01-01", updatedAt: "2026-01-01" },
      ]))
      .mockResolvedValueOnce(Response.json({ id: "new-id", name: "未命名项目", persistenceKey: "asui-ai-image-canvas-v2:new-id" }, { status: 201 }))

    render(<ProjectHome />)
    expect(await screen.findByRole("link", { name: /原有画布/ })).toBeTruthy()
    const createButton = screen.getByRole("button", { name: /创建新项目/ })
    expect(createButton.className).toContain("w-full")
    expect(document.querySelector("#projects .grid")?.className).toContain("grid-cols-1")

    await user.click(createButton)
    await waitFor(() => expect(push).toHaveBeenCalledWith("/projects/new-id"))
    expect(fetchMock).toHaveBeenCalledWith("/api/projects", expect.objectContaining({ method: "POST" }))
  })
})
