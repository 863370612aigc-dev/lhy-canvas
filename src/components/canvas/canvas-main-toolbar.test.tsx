// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const editor = {
  getCurrentToolId: vi.fn(() => "select"),
  getOnlySelectedShape: vi.fn(() => null),
  isIn: vi.fn(() => false),
  setCurrentTool: vi.fn(),
}

vi.mock("tldraw", () => ({
  DefaultQuickActions: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DefaultQuickActionsContent: () => null,
  DefaultStylePanel: () => null,
  useActions: () => ({}),
  useEditor: () => editor,
  useValue: (_name: string, getter: () => unknown) => getter(),
}))

vi.mock("@hugeicons/react", () => ({
  HugeiconsIcon: () => <span aria-hidden="true" />,
}))

import {
  CanvasMainToolbar,
  CanvasMainToolbarContext,
} from "./canvas-main-toolbar"

describe("CanvasMainToolbar backup action", () => {
  beforeEach(() => vi.clearAllMocks())

  it("adds backup without changing the existing toolbar callbacks", () => {
    const actions = {
      assistantMode: "codex" as const,
      assistantOpen: false,
      assistantBusy: false,
      onCreateImageNode: vi.fn(),
      onCreateVideoNode: vi.fn(),
      onToggleAssistant: vi.fn(),
      onOpenApiConfig: vi.fn(),
      onOpenBackup: vi.fn(),
      slicingActive: false,
      sliceResultCount: 0,
      onToggleSlicing: vi.fn(),
      onDownloadSliceArchive: vi.fn(),
    }

    render(
      <CanvasMainToolbarContext.Provider value={actions}>
        <CanvasMainToolbar />
      </CanvasMainToolbarContext.Provider>
    )

    fireEvent.click(screen.getByRole("button", { name: "新建图片节点" }))
    fireEvent.click(screen.getByRole("button", { name: "新建视频节点" }))
    fireEvent.click(screen.getByRole("button", { name: "API 设置" }))
    fireEvent.click(screen.getByRole("button", { name: "打开Codex" }))
    fireEvent.click(screen.getByRole("button", { name: "备份与恢复" }))

    expect(actions.onCreateImageNode).toHaveBeenCalledOnce()
    expect(actions.onCreateVideoNode).toHaveBeenCalledOnce()
    expect(actions.onOpenApiConfig).toHaveBeenCalledOnce()
    expect(actions.onToggleAssistant).toHaveBeenCalledOnce()
    expect(actions.onOpenBackup).toHaveBeenCalledOnce()
  })
})
