/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { UntouchedCanvasComparison } from "@/lib/canvas-backup/current-state"
import type { RestoreJournal } from "@/lib/canvas-backup/restore-contract"

import { CanvasRecoveryGate } from "./canvas-recovery-gate"

const browserNew: Extract<
  UntouchedCanvasComparison,
  { status: "browser-new" }
> = {
  status: "browser-new",
  browserRevision: "browser-revision",
  serverRevision: null,
  mutationsBlocked: true,
  importAllowed: false,
  choices: ["use-browser"],
}

const conflict: Extract<UntouchedCanvasComparison, { status: "conflict" }> = {
  status: "conflict",
  reason: "revision-mismatch",
  browserRevision: "browser-revision",
  serverRevision: "server-revision",
  mutationsBlocked: true,
  importAllowed: false,
  choices: ["use-browser", "use-server"],
}

const browserEmpty: Extract<UntouchedCanvasComparison, { status: "conflict" }> = {
  status: "conflict",
  reason: "browser-empty",
  browserRevision: null,
  serverRevision: "server-revision",
  mutationsBlocked: true,
  importAllowed: false,
  choices: ["use-server"],
}

const pendingRestore: RestoreJournal = {
  format: "lhy-canvas-restore-journal",
  schemaVersion: 1,
  id: "restore-journal",
  phase: "server-committed",
  mode: "restore",
  stagingId: "restore-staging",
  archiveSha256: "a".repeat(64),
  targetRevision: "target-revision",
  preRestoreRevision: "pre-restore-revision",
  preRestoreBackupId: "pre-restore-backup",
  serverBaseRevision: "server-base-revision",
  browserBaseRevision: "browser-base-revision",
  expectedBrowserRevision: "target-revision",
  createdAt: "2026-08-12T00:00:00.000Z",
  updatedAt: "2026-08-12T00:01:00.000Z",
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("CanvasRecoveryGate", () => {
  it("renders browser-new as a persistent alert modal with one safe choice", () => {
    render(
      <CanvasRecoveryGate
        comparison={browserNew}
        pendingRestore={null}
        onUseBrowser={vi.fn()}
        onUseServer={vi.fn()}
        onContinueRestore={vi.fn()}
        onRollbackRestore={vi.fn()}
      />
    )

    const alert = screen.getByRole("alert")
    const dialog = screen.getByRole("alertdialog", { name: "确认首次画布保存" })
    expect(alert.contains(dialog)).toBe(true)
    expect(dialog.getAttribute("aria-modal")).toBe("true")
    expect(dialog.className).toContain("canvas-recovery-gate__dialog")
    expect(screen.getByText(/浏览器中的当前画布会成为本机安全副本/)).not.toBeNull()
    expect(screen.getByRole("button", { name: "使用浏览器画布" })).not.toBeNull()
    expect(screen.queryByRole("button", { name: "使用本机安全副本" })).toBeNull()
    expect(screen.queryByRole("button", { name: /关闭|取消/ })).toBeNull()
  })

  it("renders both conflict choices with clear Chinese impact text", async () => {
    const onUseBrowser = vi.fn()
    const onUseServer = vi.fn()
    const user = userEvent.setup()
    render(
      <CanvasRecoveryGate
        comparison={conflict}
        pendingRestore={null}
        onUseBrowser={onUseBrowser}
        onUseServer={onUseServer}
        onContinueRestore={vi.fn()}
        onRollbackRestore={vi.fn()}
      />
    )

    expect(screen.getByText(/两份画布内容不同/)).not.toBeNull()
    expect(screen.getByText(/使用浏览器画布：本机安全副本将被浏览器当前内容替换/)).not.toBeNull()
    expect(screen.getByText(/使用本机安全副本：浏览器当前画布将被本机安全副本替换/)).not.toBeNull()

    await user.click(screen.getByRole("button", { name: "使用浏览器画布" }))
    expect(onUseBrowser).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole("button", { name: "使用本机安全副本" }))
    expect(onUseServer).toHaveBeenCalledTimes(1)
  })

  it("never offers to overwrite the only local safety copy when the browser is empty", () => {
    render(
      <CanvasRecoveryGate
        comparison={browserEmpty}
        pendingRestore={null}
        onUseBrowser={vi.fn()}
        onUseServer={vi.fn()}
        onContinueRestore={vi.fn()}
        onRollbackRestore={vi.fn()}
      />
    )

    expect(screen.getByRole("alertdialog", { name: "恢复本机安全副本" })).not.toBeNull()
    expect(screen.getByRole("button", { name: "恢复本机安全副本" })).not.toBeNull()
    expect(screen.queryByRole("button", { name: "使用浏览器画布" })).toBeNull()
  })

  it("prioritizes a pending journal and offers continue or rollback", async () => {
    const onContinueRestore = vi.fn()
    const onRollbackRestore = vi.fn()
    const user = userEvent.setup()
    render(
      <CanvasRecoveryGate
        comparison={conflict}
        pendingRestore={pendingRestore}
        onUseBrowser={vi.fn()}
        onUseServer={vi.fn()}
        onContinueRestore={onContinueRestore}
        onRollbackRestore={onRollbackRestore}
      />
    )

    expect(screen.getByRole("alertdialog", { name: "恢复尚未完成" })).not.toBeNull()
    expect(screen.getByText(/继续恢复会把目标备份载入浏览器/)).not.toBeNull()
    expect(screen.getByText(/回滚会恢复到操作前保存的画布/)).not.toBeNull()
    expect(screen.queryByRole("button", { name: "使用浏览器画布" })).toBeNull()

    await user.click(screen.getByRole("button", { name: "继续恢复" }))
    expect(onContinueRestore).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole("button", { name: "回滚" }))
    expect(onRollbackRestore).toHaveBeenCalledTimes(1)
  })

  it("cannot be bypassed by Escape or backdrop clicks", async () => {
    const onUseBrowser = vi.fn()
    const onUseServer = vi.fn()
    const user = userEvent.setup()
    render(
      <CanvasRecoveryGate
        comparison={conflict}
        pendingRestore={null}
        onUseBrowser={onUseBrowser}
        onUseServer={onUseServer}
        onContinueRestore={vi.fn()}
        onRollbackRestore={vi.fn()}
      />
    )

    await user.keyboard("{Escape}")
    fireEvent.click(document.querySelector(".canvas-recovery-gate__backdrop")!)

    expect(screen.getByRole("alertdialog")).not.toBeNull()
    expect(onUseBrowser).not.toHaveBeenCalled()
    expect(onUseServer).not.toHaveBeenCalled()
  })

  it("moves focus into the modal and traps forward and reverse Tab", async () => {
    const outside = document.createElement("button")
    outside.textContent = "outside"
    document.body.append(outside)
    outside.focus()
    const user = userEvent.setup()

    render(
      <CanvasRecoveryGate
        comparison={conflict}
        pendingRestore={null}
        onUseBrowser={vi.fn()}
        onUseServer={vi.fn()}
        onContinueRestore={vi.fn()}
        onRollbackRestore={vi.fn()}
      />
    )

    const first = screen.getByRole("button", { name: "使用浏览器画布" })
    const last = screen.getByRole("button", { name: "使用本机安全副本" })
    await waitFor(() => expect(document.activeElement).toBe(first))

    last.focus()
    await user.tab()
    expect(document.activeElement).toBe(first)

    first.focus()
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(last)

    outside.remove()
  })

  it("pulls programmatic focus back into the blocking modal", async () => {
    const outside = document.createElement("button")
    outside.textContent = "outside"
    document.body.append(outside)
    render(
      <CanvasRecoveryGate
        comparison={conflict}
        pendingRestore={null}
        onUseBrowser={vi.fn()}
        onUseServer={vi.fn()}
        onContinueRestore={vi.fn()}
        onRollbackRestore={vi.fn()}
      />
    )

    const first = screen.getByRole("button", { name: "使用浏览器画布" })
    await waitFor(() => expect(document.activeElement).toBe(first))
    outside.focus()
    expect(document.activeElement).toBe(first)

    outside.remove()
  })

  it("exposes busy state and disables every recovery action", () => {
    render(
      <CanvasRecoveryGate
        comparison={conflict}
        pendingRestore={null}
        busyAction="use-server"
        onUseBrowser={vi.fn()}
        onUseServer={vi.fn()}
        onContinueRestore={vi.fn()}
        onRollbackRestore={vi.fn()}
      />
    )

    const dialog = screen.getByRole("alertdialog")
    const browserButton = screen.getByRole("button", { name: "使用浏览器画布" })
    const serverButton = screen.getByRole("button", { name: "正在载入本机安全副本…" })
    expect(dialog.getAttribute("aria-busy")).toBe("true")
    expect((browserButton as HTMLButtonElement).disabled).toBe(true)
    expect((serverButton as HTMLButtonElement).disabled).toBe(true)
    expect(serverButton.getAttribute("aria-busy")).toBe("true")
    expect(screen.getByRole("status").textContent).toContain("正在载入本机安全副本")
  })

  it("keeps a rejected action error visible and retries it", async () => {
    const onContinueRestore = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("服务暂时不可用"))
      .mockResolvedValueOnce()
    const user = userEvent.setup()
    render(
      <CanvasRecoveryGate
        comparison={null}
        pendingRestore={pendingRestore}
        onUseBrowser={vi.fn()}
        onUseServer={vi.fn()}
        onContinueRestore={onContinueRestore}
        onRollbackRestore={vi.fn()}
      />
    )

    await user.click(screen.getByRole("button", { name: "继续恢复" }))
    const error = await screen.findByText("服务暂时不可用")
    expect(error.getAttribute("role")).toBe("alert")
    expect(screen.getByRole("button", { name: "重试继续恢复" })).not.toBeNull()

    await user.click(screen.getByRole("button", { name: "重试继续恢复" }))
    await waitFor(() => expect(onContinueRestore).toHaveBeenCalledTimes(2))
    expect(screen.queryByText("服务暂时不可用")).toBeNull()
  })

  it("renders nothing when recovery is not blocking", () => {
    const { container } = render(
      <CanvasRecoveryGate
        comparison={null}
        pendingRestore={null}
        onUseBrowser={vi.fn()}
        onUseServer={vi.fn()}
        onContinueRestore={vi.fn()}
        onRollbackRestore={vi.fn()}
      />
    )

    expect(container.innerHTML).toBe("")
  })
})
