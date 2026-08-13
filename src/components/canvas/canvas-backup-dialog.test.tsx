/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type {
  CanvasBackupApiClient,
  CanvasRestorePreview,
} from "@/lib/canvas/backup-client"
import type { RestoreJournal } from "@/lib/canvas-backup/restore-contract"
import type { StoredCanvasBackupSummary } from "@/lib/canvas-backup/store"

vi.mock("@/components/canvas-agent/canvas-workspace-entry", () => ({
  CanvasWorkspaceEntry: () => <div data-testid="workspace-entry">工作空间入口</div>,
}))

import {
  CanvasBackupDialog,
  createCanvasBackupDialogOperations,
  type CanvasBackupDialogOperations,
} from "./canvas-backup-dialog"

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

const revision = "abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890"

const manualBackup: StoredCanvasBackupSummary = {
  id: "manual-1",
  reason: "manual",
  createdAt: "2026-08-12T08:00:00.000Z",
  revision,
  bytes: 2048,
  sha256: "a".repeat(64),
  integrity: "verified",
  appVersion: "2.1.3",
  imageCount: 2,
  videoCount: 1,
  fileName: "canvas.zip",
}

const automaticBackup: StoredCanvasBackupSummary = {
  ...manualBackup,
  id: "automatic-1",
  reason: "automatic",
  createdAt: "2026-08-12T09:00:00.000Z",
  revision: "1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef",
}

const corruptBackup: StoredCanvasBackupSummary = {
  ...manualBackup,
  id: "corrupt-1",
  integrity: "corrupt",
  errorCode: "backup-integrity-failed",
}

const preview = {
  token: "opaque-token",
  archiveSha256: "b".repeat(64),
  targetRevision: "fedcba0987654321fedcba0987654321fedcba0987654321fedcba0987654321",
  serverBaseRevision: revision,
  browserBaseRevision: revision,
  expiresAt: "2026-08-12T10:00:00.000Z",
  canvas: { tldrawFileFormatVersion: 1, schema: {}, records: [] },
  graph: {
    schemaVersion: "1.0.0",
    versions: [
      { versionId: "v1", kind: "image", origin: "runtime" },
      { versionId: "v2", kind: "image", origin: "runtime" },
      { versionId: "v3", kind: "video", origin: "record" },
    ],
    mediaReferences: [],
  },
  imageCount: 2,
  videoCount: 1,
  warnings: ["旧版提示：恢复后请检查排版"],
  conflicts: [],
  backupVersion: "1.0.0",
  appVersion: "2.1.3",
  schemaVersion: "1.0.0",
} as unknown as CanvasRestorePreview

const pendingRestore: RestoreJournal = {
  format: "lhy-canvas-restore-journal",
  schemaVersion: 1,
  id: "journal-1",
  phase: "server-committed",
  mode: "restore",
  stagingId: "staging-1",
  archiveSha256: "c".repeat(64),
  targetRevision: preview.targetRevision,
  preRestoreRevision: revision,
  preRestoreBackupId: "pre-restore-1",
  serverBaseRevision: revision,
  browserBaseRevision: revision,
  expectedBrowserRevision: preview.targetRevision,
  createdAt: "2026-08-12T08:00:00.000Z",
  updatedAt: "2026-08-12T08:01:00.000Z",
}

function operationMocks(
  overrides: Partial<CanvasBackupDialogOperations> = {}
): CanvasBackupDialogOperations {
  return {
    listBackups: vi.fn().mockResolvedValue([
      automaticBackup,
      manualBackup,
      corruptBackup,
    ]),
    createAndDownload: vi.fn().mockResolvedValue(manualBackup),
    downloadBackup: vi.fn().mockResolvedValue(undefined),
    previewStored: vi.fn().mockResolvedValue(preview),
    previewUpload: vi.fn().mockResolvedValue(preview),
    restore: vi.fn().mockResolvedValue(undefined),
    continuePending: vi.fn().mockResolvedValue(undefined),
    rollbackPending: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

function renderDialog(input: {
  open?: boolean
  operations?: CanvasBackupDialogOperations
  pending?: RestoreJournal | null
  onClose?: () => void
} = {}) {
  const props = {
    open: input.open ?? true,
    revision,
    operations: input.operations ?? operationMocks(),
    pendingRestore: input.pending,
    onClose: input.onClose ?? vi.fn(),
  }
  return { ...render(<CanvasBackupDialog {...props} />), props }
}

beforeEach(() => {
  Reflect.deleteProperty(window, "showOpenFilePicker")
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-download")
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe("CanvasBackupDialog", () => {
  it("adapts verified API history, manual create/download, and both preview sources", async () => {
    const download = {
      blob: new Blob(["zip"], { type: "application/zip" }),
      fileName: "canvas-safe.zip",
    }
    const apiMocks = {
      listBackups: vi.fn().mockResolvedValue([automaticBackup]),
      createBackup: vi
        .fn()
        .mockResolvedValue({ outcome: "created", backup: manualBackup }),
      downloadBackup: vi.fn().mockResolvedValue(download),
      previewStored: vi.fn().mockResolvedValue(preview),
      previewUpload: vi.fn().mockResolvedValue(preview),
    }
    const restore = vi.fn().mockResolvedValue(undefined)
    const continuePending = vi.fn().mockResolvedValue(undefined)
    const rollbackPending = vi.fn().mockResolvedValue(undefined)
    const operations = createCanvasBackupDialogOperations({
      api: apiMocks as unknown as CanvasBackupApiClient,
      restore,
      continuePending,
      rollbackPending,
    })
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined)
    const controller = new AbortController()
    const file = new File(["PK\u0003\u0004"], "backup.zip", {
      type: "application/zip",
    })

    await expect(operations.listBackups()).resolves.toEqual([automaticBackup])
    await expect(
      operations.createAndDownload(revision, controller.signal)
    ).resolves.toEqual(manualBackup)
    await expect(
      operations.previewStored(manualBackup.id, revision, controller.signal)
    ).resolves.toBe(preview)
    await expect(
      operations.previewUpload(file, revision, controller.signal)
    ).resolves.toBe(preview)

    expect(apiMocks.listBackups).toHaveBeenCalledWith(true)
    expect(apiMocks.createBackup).toHaveBeenCalledWith("manual", revision)
    expect(apiMocks.downloadBackup).toHaveBeenCalledWith(manualBackup.id)
    expect(anchorClick).toHaveBeenCalledOnce()
    expect(apiMocks.previewStored).toHaveBeenCalledWith({
      backupId: manualBackup.id,
      browserBaseRevision: revision,
    })
    expect(apiMocks.previewUpload).toHaveBeenCalledWith({
      file,
      browserBaseRevision: revision,
      signal: controller.signal,
    })
  })

  it("uses the editor-owned current-capture operation instead of the displayed revision fallback", async () => {
    const currentCreate = vi
      .fn<CanvasBackupDialogOperations["createAndDownload"]>()
      .mockResolvedValue(manualBackup)
    const api = {
      listBackups: vi.fn(),
      createBackup: vi.fn(),
    } as unknown as CanvasBackupApiClient
    const operations = createCanvasBackupDialogOperations({
      api,
      createAndDownload: currentCreate,
      restore: vi.fn(),
      continuePending: vi.fn(),
      rollbackPending: vi.fn(),
    })
    const signal = new AbortController().signal

    await operations.createAndDownload(revision, signal)

    expect(currentCreate).toHaveBeenCalledWith(revision, signal)
    expect(api.createBackup).not.toHaveBeenCalled()
  })

  it("covers closed/selecting with revision, verified automatic result, history, and workspace", async () => {
    const operations = operationMocks()
    const closed = renderDialog({ open: false, operations })

    expect(screen.queryByRole("dialog")).toBeNull()
    expect(operations.listBackups).not.toHaveBeenCalled()

    closed.rerender(
      <CanvasBackupDialog
        open
        revision={revision}
        operations={operations}
        onClose={closed.props.onClose}
      />
    )

    const dialog = await screen.findByRole("dialog", { name: "画布备份与恢复" })
    expect(dialog.getAttribute("data-state")).toBe("selecting")
    expect(dialog.getAttribute("aria-busy")).toBe("false")
    expect(screen.getByText(/当前画布版本/).textContent).toContain("abcdef123456")
    expect(await screen.findByText("最近已验证的自动备份")).not.toBeNull()
    expect(screen.getAllByText("已验证").length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText("自动备份")).not.toBeNull()
    expect(screen.getByText("损坏")).not.toBeNull()
    expect(screen.getByTestId("workspace-entry")).not.toBeNull()
    expect(screen.getByRole("status").getAttribute("aria-live")).toBe("polite")
  })

  it("covers creating, cancellation, retry, success, and native Enter/Space activation", async () => {
    const pendingCreate = deferred<StoredCanvasBackupSummary>()
    const createAndDownload = vi
      .fn<CanvasBackupDialogOperations["createAndDownload"]>()
      .mockReturnValueOnce(pendingCreate.promise)
      .mockResolvedValueOnce(manualBackup)
      .mockResolvedValueOnce(manualBackup)
    const operations = operationMocks({ createAndDownload })
    const user = userEvent.setup()
    renderDialog({ operations })

    const createButton = await screen.findByRole("button", {
      name: "立即备份并下载",
    })
    createButton.focus()
    await user.keyboard(" ")

    expect(createAndDownload).toHaveBeenCalledWith(revision, expect.any(AbortSignal))
    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("creating")
    expect(screen.getByRole("dialog").getAttribute("aria-busy")).toBe("true")

    await user.click(screen.getByRole("button", { name: "取消操作" }))
    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("cancelled")

    await user.click(screen.getByRole("button", { name: "重试" }))
    await waitFor(() =>
      expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("success")
    )
    expect(screen.getByText("备份已创建并开始下载")).not.toBeNull()

    await user.click(screen.getByRole("button", { name: "返回备份" }))
    const createAgain = screen.getByRole("button", {
      name: "立即备份并下载",
    })
    createAgain.focus()
    await user.keyboard("{Enter}")
    await waitFor(() =>
      expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("success")
    )
    expect(createAndDownload).toHaveBeenCalledTimes(3)
  })

  it("uses showOpenFilePicker, previews media/version/warnings, requires confirmation, and restores", async () => {
    const file = new File(["PK\u0003\u0004"], "backup.zip", {
      type: "application/zip",
    })
    const picker = vi.fn().mockResolvedValue([
      { getFile: vi.fn().mockResolvedValue(file) },
    ])
    Object.defineProperty(window, "showOpenFilePicker", {
      configurable: true,
      value: picker,
    })
    const previewWait = deferred<CanvasRestorePreview>()
    const restoreWait = deferred<void>()
    const previewUpload = vi.fn().mockReturnValue(previewWait.promise)
    const restore = vi
      .fn<CanvasBackupDialogOperations["restore"]>()
      .mockImplementation(async (_preview, options) => {
        options.onProgress("safety-backup")
        return restoreWait.promise
      })
    const operations = operationMocks({ previewUpload, restore })
    const user = userEvent.setup()
    renderDialog({ operations })
    await screen.findByText("最近已验证的自动备份")

    await user.click(screen.getByRole("button", { name: "从 ZIP 恢复" }))

    expect(picker).toHaveBeenCalledWith(
      expect.objectContaining({ multiple: false })
    )
    await waitFor(() =>
      expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("previewing")
    )
    expect(previewUpload).toHaveBeenCalledWith(file, revision, expect.any(AbortSignal))

    previewWait.resolve(preview)
    await waitFor(() =>
      expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("confirming")
    )
    expect(screen.getByText("2 张图片")).not.toBeNull()
    expect(screen.getByText("1 个视频")).not.toBeNull()
    expect(screen.getByText("3 个版本节点")).not.toBeNull()
    expect(screen.getByText("备份格式 1.0.0")).not.toBeNull()
    expect(screen.getByText("应用版本 2.1.3")).not.toBeNull()
    expect(screen.getByText("结构版本 1.0.0")).not.toBeNull()
    expect(screen.getByText("旧版提示：恢复后请检查排版")).not.toBeNull()

    const confirmButton = screen.getByRole("button", { name: "确认恢复画布" })
    expect((confirmButton as HTMLButtonElement).disabled).toBe(true)
    await user.click(
      screen.getByRole("checkbox", { name: "我确认用此备份替换当前画布" })
    )
    expect((confirmButton as HTMLButtonElement).disabled).toBe(false)
    await user.click(confirmButton)

    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("restoring")
    expect(screen.getByText("正在创建恢复前安全备份")).not.toBeNull()
    restoreWait.resolve()
    await waitFor(() =>
      expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("success")
    )
    expect(screen.getByText("画布恢复完成并通过版本校验")).not.toBeNull()
  })

  it("keeps a hidden ZIP input fallback and aborts an in-flight preview", async () => {
    const previewWait = deferred<CanvasRestorePreview>()
    let receivedSignal: AbortSignal | undefined
    const previewUpload = vi
      .fn<CanvasBackupDialogOperations["previewUpload"]>()
      .mockImplementation((_file, _revision, signal) => {
        receivedSignal = signal
        return previewWait.promise
      })
    const operations = operationMocks({ previewUpload })
    const user = userEvent.setup()
    const { container } = renderDialog({ operations })
    await screen.findByText("最近已验证的自动备份")

    const input = container.querySelector<HTMLInputElement>(
      'input[type="file"]'
    )
    expect(input).not.toBeNull()
    expect(input?.hidden).toBe(true)
    expect(input?.accept).toBe(".zip,application/zip")

    await user.upload(
      input!,
      new File(["PK\u0003\u0004"], "fallback.zip", {
        type: "application/zip",
      })
    )
    await waitFor(() =>
      expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("previewing")
    )
    await user.click(screen.getByRole("button", { name: "取消操作" }))

    expect(receivedSignal?.aborted).toBe(true)
    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("cancelled")
  })

  it("marks a cancelled native picker without treating it as an error", async () => {
    Object.defineProperty(window, "showOpenFilePicker", {
      configurable: true,
      value: vi.fn().mockRejectedValue(
        new DOMException("The user aborted a request", "AbortError")
      ),
    })
    const user = userEvent.setup()
    renderDialog()
    await screen.findByText("最近已验证的自动备份")

    await user.click(screen.getByRole("button", { name: "从 ZIP 恢复" }))

    await waitFor(() =>
      expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("cancelled")
    )
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByText("已取消选择，画布没有更改")).not.toBeNull()
  })

  it("previews a verified history item but never enables a corrupt restore", async () => {
    const previewStored = vi.fn().mockResolvedValue(preview)
    const operations = operationMocks({ previewStored })
    const user = userEvent.setup()
    renderDialog({ operations })
    await screen.findByText("最近已验证的自动备份")

    const restoreButtons = screen.getAllByRole("button", { name: "预览恢复" })
    expect(restoreButtons).toHaveLength(2)
    await user.click(restoreButtons[0])

    expect(previewStored).toHaveBeenCalledWith(
      automaticBackup.id,
      revision,
      expect.any(AbortSignal)
    )
    expect(await screen.findByText("确认恢复")).not.toBeNull()
  })

  it("covers pending continue and rollback progress with cancel-safe signals", async () => {
    const continueWait = deferred<void>()
    const rollbackWait = deferred<void>()
    let continueSignal: AbortSignal | undefined
    let rollbackSignal: AbortSignal | undefined
    const continuePending = vi
      .fn<CanvasBackupDialogOperations["continuePending"]>()
      .mockImplementation((_journal, options) => {
        continueSignal = options.signal
        options.onProgress("loading")
        return continueWait.promise
      })
    const rollbackPending = vi
      .fn<CanvasBackupDialogOperations["rollbackPending"]>()
      .mockImplementation((_journal, options) => {
        rollbackSignal = options.signal
        options.onProgress("rolling-back")
        return rollbackWait.promise
      })
    const operations = operationMocks({ continuePending, rollbackPending })
    const user = userEvent.setup()
    const first = renderDialog({ operations, pending: pendingRestore })
    await screen.findByText("检测到未完成的恢复")

    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("pending")
    await user.click(screen.getByRole("button", { name: "继续恢复" }))
    expect(continuePending).toHaveBeenCalledWith(
      pendingRestore,
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )
    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("restoring")
    await user.click(screen.getByRole("button", { name: "取消操作" }))
    expect(continueSignal?.aborted).toBe(true)
    first.unmount()

    renderDialog({ operations, pending: pendingRestore })
    await screen.findByText("检测到未完成的恢复")
    await user.click(screen.getByRole("button", { name: "回滚到恢复前" }))
    expect(rollbackSignal?.aborted).toBe(false)
    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("rolling-back")
    rollbackWait.resolve()
    await waitFor(() =>
      expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("success")
    )
  })

  it("redacts internal failures, exposes an alert, and retries history loading", async () => {
    const listBackups = vi
      .fn<CanvasBackupDialogOperations["listBackups"]>()
      .mockRejectedValueOnce(
        new Error("C:\\Users\\private\\backup.zip API_KEY=do-not-render")
      )
      .mockResolvedValueOnce([automaticBackup])
    const operations = operationMocks({ listBackups })
    const user = userEvent.setup()
    renderDialog({ operations })

    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toContain("无法读取备份历史")
    expect(document.body.textContent).not.toContain("C:\\Users\\private")
    expect(document.body.textContent).not.toContain("do-not-render")
    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("error")

    await user.click(screen.getByRole("button", { name: "重试" }))
    expect(await screen.findByText("最近已验证的自动备份")).not.toBeNull()
    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("selecting")
  })

  it("returns focus, closes with Escape/backdrop, and traps Tab in both directions", async () => {
    const operations = operationMocks()
    const user = userEvent.setup()

    function Harness() {
      const [open, setOpen] = React.useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            打开备份
          </button>
          <CanvasBackupDialog
            open={open}
            revision={revision}
            operations={operations}
            onClose={() => setOpen(false)}
          />
        </>
      )
    }

    const React = await import("react")
    render(<Harness />)
    const opener = screen.getByRole("button", { name: "打开备份" })
    await user.click(opener)
    const dialog = await screen.findByRole("dialog")
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))

    const close = screen.getByRole("button", { name: "关闭备份与恢复" })
    const last = screen.getByRole("button", { name: "从 ZIP 恢复" })
    last.focus()
    await user.tab()
    expect(document.activeElement).toBe(close)
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(last)

    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(opener))

    await user.click(opener)
    await screen.findByRole("dialog")
    fireEvent.mouseDown(screen.getByTestId("canvas-backup-backdrop"), {
      target: screen.getByTestId("canvas-backup-backdrop"),
    })
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})
