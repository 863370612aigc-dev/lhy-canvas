/** @vitest-environment jsdom */

import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CanvasWorkspaceOutcome } from "@/lib/canvas/workspace"

const workspaceMocks = vi.hoisted(() => ({
  choose: vi.fn<() => Promise<CanvasWorkspaceOutcome>>(),
  getInfo: vi.fn<() => Promise<CanvasWorkspaceOutcome>>(),
}))

vi.mock("@/lib/canvas/workspace", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/canvas/workspace")>()
  return {
    ...actual,
    chooseCanvasWorkspace: workspaceMocks.choose,
    getCanvasWorkspaceInfo: workspaceMocks.getInfo,
  }
})

vi.mock("@hugeicons/react", () => ({
  HugeiconsIcon: () => <svg aria-hidden="true" />,
}))

import {
  notifyCanvasWorkspacePersistenceError,
} from "@/lib/canvas/workspace"
import { CanvasWorkspaceEntry } from "./canvas-workspace-entry"

const configured = (name = "中文 工作空间"): CanvasWorkspaceOutcome => ({
  capability: "native-browser",
  outcome: "configured",
  supported: true,
  name,
  permission: "granted",
})

beforeEach(() => {
  workspaceMocks.getInfo.mockResolvedValue(configured())
  workspaceMocks.choose.mockResolvedValue(configured())
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("CanvasWorkspaceEntry", () => {
  it("renders the validated configured workspace with an announced status", async () => {
    render(<CanvasWorkspaceEntry />)

    expect(await screen.findByText("当前工作空间：中文 工作空间")).not.toBeNull()
    expect(screen.getByRole("status").getAttribute("aria-live")).toBe("polite")
    expect(
      (screen.getByRole("button", { name: "选择文件存放位置" }) as HTMLButtonElement)
        .disabled
    ).toBe(false)
  })

  it("keeps the prior workspace visible when native selection is cancelled", async () => {
    workspaceMocks.choose.mockResolvedValue({
      capability: "native-browser",
      outcome: "cancelled",
      supported: true,
      permission: "unselected",
      message: "已取消选择，原工作空间未更改",
    })
    const user = userEvent.setup()
    render(<CanvasWorkspaceEntry />)
    await screen.findByText("当前工作空间：中文 工作空间")

    await user.click(screen.getByRole("button", { name: "选择文件存放位置" }))

    expect(await screen.findByText("已取消选择，原工作空间未更改")).not.toBeNull()
    expect(screen.getByText("当前工作空间：中文 工作空间")).not.toBeNull()
  })

  it("announces permission denial and retains the prior selection", async () => {
    workspaceMocks.choose.mockResolvedValue({
      capability: "native-browser",
      outcome: "permission-denied",
      supported: true,
      permission: "denied",
      message: "未获得文件夹读写权限，原工作空间未更改",
    })
    const user = userEvent.setup()
    render(<CanvasWorkspaceEntry />)
    await screen.findByText("当前工作空间：中文 工作空间")

    await user.click(screen.getByRole("button", { name: "选择文件存放位置" }))

    expect(
      await screen.findByText("未获得文件夹读写权限，原工作空间未更改")
    ).not.toBeNull()
    expect(screen.getByText("当前工作空间：中文 工作空间")).not.toBeNull()
  })

  it("shows the zip-only capability without offering a fake folder picker", async () => {
    workspaceMocks.getInfo.mockResolvedValue({
      capability: "zip-only",
      outcome: "unsupported",
      supported: false,
      permission: "unsupported",
      message: "当前环境不支持文件夹直连，请使用 ZIP 导入或导出",
    })
    render(<CanvasWorkspaceEntry />)

    expect(
      await screen.findByText("当前环境不支持文件夹直连，请使用 ZIP 导入或导出")
    ).not.toBeNull()
    expect(
      (screen.getByRole("button", { name: "选择文件存放位置" }) as HTMLButtonElement)
        .disabled
    ).toBe(true)
  })

  it("supports keyboard selection and exposes busy state", async () => {
    let resolveSelection: ((value: CanvasWorkspaceOutcome) => void) | undefined
    workspaceMocks.choose.mockReturnValue(
      new Promise((resolve) => {
        resolveSelection = resolve
      })
    )
    const user = userEvent.setup()
    render(<CanvasWorkspaceEntry />)
    const button = await screen.findByRole("button", { name: "选择文件存放位置" })

    await user.tab()
    expect(document.activeElement).toBe(button)
    await user.keyboard("{Enter}")
    expect(button.getAttribute("aria-busy")).toBe("true")
    expect(screen.getByText("正在选择...")).not.toBeNull()

    resolveSelection?.(configured("新工作空间"))
    await waitFor(() => expect(screen.getByText("当前工作空间：新工作空间")).not.toBeNull())
    expect(button.getAttribute("aria-busy")).toBe("false")
  })

  it("renders one visible alert for duplicate workspace save failures", async () => {
    render(<CanvasWorkspaceEntry />)
    await screen.findByText("当前工作空间：中文 工作空间")

    notifyCanvasWorkspacePersistenceError("save-failed")
    notifyCanvasWorkspacePersistenceError("save-failed")

    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toContain("画布未能保存到工作空间，请检查文件夹权限后重试")
    expect(screen.getAllByRole("alert")).toHaveLength(1)
  })
})
