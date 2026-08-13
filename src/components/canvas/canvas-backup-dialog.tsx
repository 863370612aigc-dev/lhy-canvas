"use client"

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react"

import { CanvasWorkspaceEntry } from "@/components/canvas-agent/canvas-workspace-entry"
import {
  CanvasBackupClientError,
  latestVerifiedAutomaticBackup,
  triggerCanvasBackupDownload,
  type CanvasBackupApiClient,
  type CanvasRestorePreview,
  type RestoreClientProgress,
} from "@/lib/canvas/backup-client"
import type { RestoreJournal } from "@/lib/canvas-backup/restore-contract"
import type { StoredCanvasBackupSummary } from "@/lib/canvas-backup/store"

export type CanvasBackupDialogState =
  | "closed"
  | "selecting"
  | "creating"
  | "previewing"
  | "confirming"
  | "restoring"
  | "pending"
  | "rolling-back"
  | "success"
  | "error"
  | "cancelled"

export type CanvasBackupProgressOptions = {
  readonly signal: AbortSignal
  readonly onProgress: (phase: RestoreClientProgress) => void
}

export type CanvasBackupDialogOperations = {
  listBackups(): Promise<readonly StoredCanvasBackupSummary[]>
  createAndDownload(
    revision: string,
    signal: AbortSignal
  ): Promise<StoredCanvasBackupSummary>
  downloadBackup?(backupId: string, signal: AbortSignal): Promise<void>
  previewStored(
    backupId: string,
    revision: string,
    signal: AbortSignal
  ): Promise<CanvasRestorePreview>
  previewUpload(
    file: File,
    revision: string,
    signal: AbortSignal
  ): Promise<CanvasRestorePreview>
  restore(
    preview: CanvasRestorePreview,
    options: CanvasBackupProgressOptions
  ): Promise<void>
  continuePending(
    journal: RestoreJournal,
    options: CanvasBackupProgressOptions
  ): Promise<void>
  rollbackPending(
    journal: RestoreJournal,
    options: CanvasBackupProgressOptions
  ): Promise<void>
}

export type CreateCanvasBackupDialogOperationsInput = {
  readonly api: CanvasBackupApiClient
  readonly createAndDownload?: CanvasBackupDialogOperations["createAndDownload"]
  readonly restore: CanvasBackupDialogOperations["restore"]
  readonly continuePending: CanvasBackupDialogOperations["continuePending"]
  readonly rollbackPending: CanvasBackupDialogOperations["rollbackPending"]
}

/**
 * Adapts the low-level local backup API to the dialog's user-level operations.
 * Canvas loading stays injected because only the owning editor can perform it.
 */
export function createCanvasBackupDialogOperations(
  input: CreateCanvasBackupDialogOperationsInput
): CanvasBackupDialogOperations {
  const { api } = input
  return {
    listBackups: () => api.listBackups(true),
    createAndDownload: input.createAndDownload ?? (async (revision, signal) => {
      throwIfAborted(signal)
      const result = await api.createBackup("manual", revision)
      throwIfAborted(signal)
      const download = await api.downloadBackup(result.backup.id)
      throwIfAborted(signal)
      triggerCanvasBackupDownload(download)
      return result.backup
    }),
    async downloadBackup(backupId, signal) {
      throwIfAborted(signal)
      const download = await api.downloadBackup(backupId)
      throwIfAborted(signal)
      triggerCanvasBackupDownload(download)
    },
    async previewStored(backupId, revision, signal) {
      throwIfAborted(signal)
      const result = await api.previewStored({
        backupId,
        browserBaseRevision: revision,
      })
      throwIfAborted(signal)
      return result
    },
    previewUpload(file, revision, signal) {
      return api.previewUpload({
        file,
        browserBaseRevision: revision,
        signal,
      })
    },
    restore: input.restore,
    continuePending: input.continuePending,
    rollbackPending: input.rollbackPending,
  }
}

export type CanvasBackupDialogProps = {
  readonly open: boolean
  readonly revision: string
  readonly operations: CanvasBackupDialogOperations
  readonly pendingRestore?: RestoreJournal | null
  readonly onClose: () => void
}

type PickerHandle = { getFile(): Promise<File> }
type PickerWindow = Window & {
  showOpenFilePicker?: (options: {
    multiple: boolean
    excludeAcceptAllOption?: boolean
    types: readonly {
      description: string
      accept: Readonly<Record<string, readonly string[]>>
    }[]
  }) => Promise<readonly PickerHandle[]>
}

const BUSY_STATES = new Set<CanvasBackupDialogState>([
  "creating",
  "previewing",
  "restoring",
  "rolling-back",
])

const FOCUSABLE = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",")

export function CanvasBackupDialog({
  open,
  revision,
  operations,
  pendingRestore,
  onClose,
}: CanvasBackupDialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const controllerRef = useRef<AbortController | undefined>(undefined)
  const operationSerialRef = useRef(0)
  const retryRef = useRef<(() => void) | null>(null)
  const historyRequestRef = useRef(0)
  const [state, setState] = useState<CanvasBackupDialogState>("selecting")
  const [status, setStatus] = useState("请选择备份操作")
  const [historyLoading, setHistoryLoading] = useState(false)
  const [backups, setBackups] = useState<readonly StoredCanvasBackupSummary[]>([])
  const [preview, setPreview] = useState<CanvasRestorePreview | null>(null)
  const [confirmed, setConfirmed] = useState(false)

  useEffect(() => {
    if (!open) return
    const request = ++historyRequestRef.current
    // Opening (or changing a pending journal) intentionally starts a fresh
    // dialog session before the asynchronous history read is subscribed.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState(pendingRestore ? "pending" : "selecting")
    setStatus(
      pendingRestore
        ? "检测到未完成的恢复，请选择继续或回滚"
        : "正在读取备份历史"
    )
    setHistoryLoading(true)
    setPreview(null)
    setConfirmed(false)
    retryRef.current = null

    void operations
      .listBackups()
      .then((items) => {
        if (historyRequestRef.current !== request) return
        setBackups(items)
        if (!pendingRestore) setStatus("可以创建备份或选择一个安全副本恢复")
      })
      .catch(() => {
        if (historyRequestRef.current !== request) return
        if (pendingRestore) {
          setStatus(
            "检测到未完成的恢复；备份历史暂时不可用，请继续恢复或回滚"
          )
          return
        }
        setState("error")
        setStatus("无法读取备份历史")
        retryRef.current = retryHistory
      })
      .finally(() => {
        if (historyRequestRef.current === request) setHistoryLoading(false)
      })

    return () => {
      historyRequestRef.current += 1
    }
    // The operation methods are expected to be stable for one open session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pendingRestore?.id, operations.listBackups])

  useEffect(() => {
    if (!open) return
    const returnFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    const timer = window.setTimeout(() => {
      firstFocusable(dialogRef.current)?.focus()
    }, 0)
    return () => {
      window.clearTimeout(timer)
      returnFocus?.focus()
    }
  }, [open])

  useEffect(
    () => () => {
      controllerRef.current?.abort()
      operationSerialRef.current += 1
    },
    []
  )

  useEffect(() => {
    if (open) return
    controllerRef.current?.abort()
    controllerRef.current = undefined
    operationSerialRef.current += 1
  }, [open])

  if (!open) return null

  function beginOperation(nextState: CanvasBackupDialogState, message: string) {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const serial = ++operationSerialRef.current
    setState(nextState)
    setStatus(message)
    return { controller, serial }
  }

  function isCurrent(serial: number) {
    return operationSerialRef.current === serial
  }

  function refreshHistorySilently() {
    const request = ++historyRequestRef.current
    setHistoryLoading(true)
    void operations
      .listBackups()
      .then((items) => {
        if (historyRequestRef.current === request) setBackups(items)
      })
      .catch(() => undefined)
      .finally(() => {
        if (historyRequestRef.current === request) setHistoryLoading(false)
      })
  }

  function retryHistory() {
    const request = ++historyRequestRef.current
    setState("selecting")
    setStatus("正在重新读取备份历史")
    setHistoryLoading(true)
    retryRef.current = retryHistory
    void operations
      .listBackups()
      .then((items) => {
        if (historyRequestRef.current !== request) return
        setBackups(items)
        setState("selecting")
        setStatus("可以创建备份或选择一个安全副本恢复")
        retryRef.current = null
      })
      .catch(() => {
        if (historyRequestRef.current !== request) return
        setState("error")
        setStatus("无法读取备份历史")
      })
      .finally(() => {
        if (historyRequestRef.current === request) setHistoryLoading(false)
      })
  }

  function cancelActive() {
    controllerRef.current?.abort()
    controllerRef.current = undefined
    operationSerialRef.current += 1
    setState("cancelled")
    setStatus("操作已取消，画布没有更改")
  }

  function requestClose() {
    controllerRef.current?.abort()
    controllerRef.current = undefined
    operationSerialRef.current += 1
    onClose()
  }

  async function createAndDownload() {
    retryRef.current = () => void createAndDownload()
    const { controller, serial } = beginOperation(
      "creating",
      "正在创建并校验画布备份"
    )
    try {
      await operations.createAndDownload(revision, controller.signal)
      if (!isCurrent(serial) || controller.signal.aborted) return
      controllerRef.current = undefined
      setState("success")
      setStatus("备份已创建并开始下载")
      retryRef.current = null
      refreshHistorySilently()
    } catch (error) {
      handleOperationFailure(error, controller, serial, "备份未完成，请重试")
    }
  }

  async function downloadStored(backup: StoredCanvasBackupSummary) {
    if (!operations.downloadBackup) return
    retryRef.current = () => void downloadStored(backup)
    const { controller, serial } = beginOperation(
      "creating",
      "正在准备已验证的备份下载"
    )
    try {
      await operations.downloadBackup(backup.id, controller.signal)
      if (!isCurrent(serial) || controller.signal.aborted) return
      controllerRef.current = undefined
      setState("success")
      setStatus("备份已开始下载")
      retryRef.current = null
    } catch (error) {
      handleOperationFailure(error, controller, serial, "下载未完成，请重试")
    }
  }

  async function previewUpload(file: File) {
    retryRef.current = () => void previewUpload(file)
    const { controller, serial } = beginOperation(
      "previewing",
      "正在安全检查 ZIP 备份"
    )
    try {
      const result = await operations.previewUpload(
        file,
        revision,
        controller.signal
      )
      finishPreview(result, controller, serial)
    } catch (error) {
      handleOperationFailure(error, controller, serial, "ZIP 预览失败，请重试")
    }
  }

  async function previewStored(backup: StoredCanvasBackupSummary) {
    retryRef.current = () => void previewStored(backup)
    const { controller, serial } = beginOperation(
      "previewing",
      "正在检查已验证的安全副本"
    )
    try {
      const result = await operations.previewStored(
        backup.id,
        revision,
        controller.signal
      )
      finishPreview(result, controller, serial)
    } catch (error) {
      handleOperationFailure(error, controller, serial, "备份预览失败，请重试")
    }
  }

  function finishPreview(
    result: CanvasRestorePreview,
    controller: AbortController,
    serial: number
  ) {
    if (!isCurrent(serial) || controller.signal.aborted) return
    controllerRef.current = undefined
    setPreview(result)
    setConfirmed(false)
    setState("confirming")
    setStatus("预览检查通过；恢复前需要明确确认")
  }

  function handleOperationFailure(
    error: unknown,
    controller: AbortController,
    serial: number,
    fallback: string
  ) {
    if (!isCurrent(serial)) return
    controllerRef.current = undefined
    if (controller.signal.aborted || isAbortError(error)) {
      setState("cancelled")
      setStatus("操作已取消，画布没有更改")
      return
    }
    if (
      error instanceof CanvasBackupClientError &&
      error.code === "restore-pending"
    ) {
      setState("pending")
      setStatus("检测到未完成的恢复，请继续或回滚")
      retryRef.current = null
      return
    }
    setState("error")
    setStatus(safeErrorMessage(error, fallback))
  }

  async function chooseUpload() {
    retryRef.current = () => void chooseUpload()
    setState("selecting")
    setStatus("请选择 LHY Canvas ZIP 备份")
    const picker = (window as PickerWindow).showOpenFilePicker
    if (!picker) {
      fileInputRef.current?.click()
      return
    }
    try {
      const handles = await picker({
        multiple: false,
        excludeAcceptAllOption: true,
        types: [
          {
            description: "LHY Canvas ZIP 备份",
            accept: { "application/zip": [".zip"] },
          },
        ],
      })
      if (!handles[0]) {
        setState("cancelled")
        setStatus("已取消选择，画布没有更改")
        return
      }
      await previewUpload(await handles[0].getFile())
    } catch (error) {
      if (isAbortError(error)) {
        setState("cancelled")
        setStatus("已取消选择，画布没有更改")
        return
      }
      setState("selecting")
      setStatus("原生选择器不可用，已切换到 ZIP 文件选择")
      fileInputRef.current?.click()
    }
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ""
    if (file) void previewUpload(file)
  }

  async function runRestore(
    kind: "restore" | "continue" | "rollback",
    targetPreview?: CanvasRestorePreview,
    journal?: RestoreJournal
  ) {
    const retry = () => void runRestore(kind, targetPreview, journal)
    retryRef.current = retry
    const rollingBack = kind === "rollback"
    const { controller, serial } = beginOperation(
      rollingBack ? "rolling-back" : "restoring",
      rollingBack ? "正在回滚到恢复前画布" : "正在准备恢复画布"
    )
    const onProgress = (phase: RestoreClientProgress) => {
      if (!isCurrent(serial) || controller.signal.aborted) return
      const rollbackProgress = rollingBack || phase === "rolling-back"
      setState(rollbackProgress ? "rolling-back" : "restoring")
      setStatus(progressMessage(phase, rollbackProgress))
    }
    try {
      if (kind === "restore" && targetPreview) {
        await operations.restore(targetPreview, {
          signal: controller.signal,
          onProgress,
        })
      } else if (kind === "continue" && journal) {
        await operations.continuePending(journal, {
          signal: controller.signal,
          onProgress,
        })
      } else if (kind === "rollback" && journal) {
        await operations.rollbackPending(journal, {
          signal: controller.signal,
          onProgress,
        })
      } else {
        throw new Error("restore-operation-unavailable")
      }
      if (!isCurrent(serial) || controller.signal.aborted) return
      controllerRef.current = undefined
      setState("success")
      setStatus(
        rollingBack
          ? "已回滚到恢复前画布并通过版本校验"
          : "画布恢复完成并通过版本校验"
      )
      retryRef.current = null
      refreshHistorySilently()
    } catch (error) {
      handleOperationFailure(error, controller, serial, "恢复未完成，请重试")
    }
  }

  function handleDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault()
      requestClose()
      return
    }
    if (event.key !== "Tab") return
    const focusable = getFocusable(dialogRef.current)
    if (focusable.length === 0) {
      event.preventDefault()
      dialogRef.current?.focus()
      return
    }
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function handleBackdrop(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) requestClose()
  }

  const automatic = latestVerifiedAutomaticBackup(backups)
  const busy = BUSY_STATES.has(state)

  return (
    <div className="canvas-backup-dialog">
      <div
        className="canvas-backup-dialog__backdrop"
        data-testid="canvas-backup-backdrop"
        aria-hidden="true"
        onMouseDown={handleBackdrop}
      />
      <div
        ref={dialogRef}
        className="canvas-backup-dialog__surface"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={busy}
        data-state={state}
        tabIndex={-1}
        onKeyDown={handleDialogKeyDown}
      >
        <header className="canvas-backup-dialog__header">
          <div>
            <p className="canvas-backup-dialog__eyebrow">LOCAL SAFETY COPY</p>
            <h2 id={titleId} className="canvas-backup-dialog__title">
              画布备份与恢复
            </h2>
          </div>
          <button
            type="button"
            className="canvas-backup-dialog__close"
            aria-label="关闭备份与恢复"
            onClick={requestClose}
          >
            <span aria-hidden="true">×</span>
          </button>
        </header>

        <div className="canvas-backup-dialog__body">
          <p id={descriptionId} className="canvas-backup-dialog__description">
            备份只包含当前画布与本地媒体。恢复前会再次创建安全副本。
          </p>

          {renderStateBody()}

          <p
            className="canvas-backup-dialog__status"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {status}
          </p>

          <div className="canvas-backup-dialog__workspace">
            <CanvasWorkspaceEntry />
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,application/zip"
          hidden
          aria-hidden="true"
          tabIndex={-1}
          onChange={onFileChange}
        />
      </div>
    </div>
  )

  function renderStateBody() {
    if (state === "selecting") {
      return (
        <>
          <section className="canvas-backup-dialog__summary">
            <p className="canvas-backup-dialog__revision">
              当前画布版本 <code>{formatRevision(revision)}</code>
            </p>
            <AutomaticBackupSummary backup={automatic} />
          </section>

          <section className="canvas-backup-dialog__history" aria-busy={historyLoading}>
            <h3 className="canvas-backup-dialog__section-title">备份历史</h3>
            {historyLoading && backups.length === 0 ? (
              <p className="canvas-backup-dialog__empty">正在读取...</p>
            ) : backups.length === 0 ? (
              <p className="canvas-backup-dialog__empty">还没有本机备份</p>
            ) : (
              <ul className="canvas-backup-dialog__history-list">
                {backups.map((backup) => (
                  <HistoryItem
                    key={backup.id}
                    backup={backup}
                    canDownload={Boolean(operations.downloadBackup)}
                    onPreview={() => void previewStored(backup)}
                    onDownload={() => void downloadStored(backup)}
                  />
                ))}
              </ul>
            )}
          </section>

          <div className="canvas-backup-dialog__actions">
            <button
              type="button"
              className="canvas-backup-dialog__primary"
              onClick={() => void createAndDownload()}
            >
              立即备份并下载
            </button>
            <button
              type="button"
              className="canvas-backup-dialog__secondary"
              onClick={() => void chooseUpload()}
            >
              从 ZIP 恢复
            </button>
          </div>
        </>
      )
    }

    if (
      state === "creating" ||
      state === "previewing" ||
      state === "restoring" ||
      state === "rolling-back"
    ) {
      return (
        <section className="canvas-backup-dialog__progress">
          <h3 className="canvas-backup-dialog__section-title">
            {busyTitle(state)}
          </h3>
          <progress aria-label={busyTitle(state)} />
          <p>请保持此窗口打开，当前画布会在校验完成前保持受保护状态。</p>
          <button
            type="button"
            className="canvas-backup-dialog__cancel"
            onClick={cancelActive}
          >
            取消操作
          </button>
        </section>
      )
    }

    if (state === "confirming" && preview) {
      return (
        <section className="canvas-backup-dialog__preview">
          <h3 className="canvas-backup-dialog__section-title">确认恢复</h3>
          <p className="canvas-backup-dialog__impact">
            恢复会替换当前画布。系统会先保存恢复前安全副本；完成校验前不会解除保护。
          </p>
          <dl className="canvas-backup-dialog__preview-grid">
            <div>
              <dt>目标版本</dt>
              <dd>{formatRevision(preview.targetRevision)}</dd>
            </div>
            <div>
              <dt>媒体</dt>
              <dd>{preview.imageCount} 张图片</dd>
            </div>
            <div>
              <dt>视频</dt>
              <dd>{preview.videoCount} 个视频</dd>
            </div>
            <div>
              <dt>版本图</dt>
              <dd>{preview.graph.versions.length} 个版本节点</dd>
            </div>
          </dl>
          <div className="canvas-backup-dialog__versions">
            <span>备份格式 {safeDisplayText(preview.backupVersion, "未知")}</span>
            <span>应用版本 {safeDisplayText(preview.appVersion, "未知")}</span>
            <span>结构版本 {safeDisplayText(preview.schemaVersion, "未知")}</span>
          </div>
          {preview.warnings.length > 0 ? (
            <div className="canvas-backup-dialog__warnings">
              <h4>恢复提示</h4>
              <ul>
                {preview.warnings.map((warning, index) => (
                  <li key={index}>
                    {safeDisplayText(
                      warning,
                      "备份包含需要在恢复后检查的兼容性提示"
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {preview.conflicts.length > 0 ? (
            <div className="canvas-backup-dialog__conflicts">
              <h4>需要注意的差异</h4>
              <ul>
                {preview.conflicts.map((conflict, index) => (
                  <li key={index}>
                    {safeDisplayText(conflict, "备份与当前画布存在差异")}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <label className="canvas-backup-dialog__confirm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.currentTarget.checked)}
            />
            <span>我确认用此备份替换当前画布</span>
          </label>
          <div className="canvas-backup-dialog__actions">
            <button
              type="button"
              className="canvas-backup-dialog__secondary"
              onClick={() => {
                setPreview(null)
                setConfirmed(false)
                setState("selecting")
                setStatus("已返回备份列表，画布没有更改")
              }}
            >
              返回
            </button>
            <button
              type="button"
              className="canvas-backup-dialog__secondary canvas-backup-dialog__danger"
              disabled={!confirmed}
              onClick={() => void runRestore("restore", preview)}
            >
              确认恢复画布
            </button>
          </div>
        </section>
      )
    }

    if (state === "pending") {
      return (
        <section className="canvas-backup-dialog__pending">
          <h3 className="canvas-backup-dialog__section-title">
            检测到未完成的恢复
          </h3>
          <p>
            上一次恢复尚未完成浏览器校验。继续会载入目标备份；回滚会载入恢复前安全副本。
          </p>
          {pendingRestore ? (
            <div className="canvas-backup-dialog__actions">
              <button
                type="button"
                className="canvas-backup-dialog__primary"
                onClick={() =>
                  void runRestore("continue", undefined, pendingRestore)
                }
              >
                继续恢复
              </button>
              <button
                type="button"
                className="canvas-backup-dialog__secondary canvas-backup-dialog__danger"
                onClick={() =>
                  void runRestore("rollback", undefined, pendingRestore)
                }
              >
                回滚到恢复前
              </button>
            </div>
          ) : (
            <p className="canvas-backup-dialog__empty">
              正在等待恢复记录刷新，请保持画布关闭编辑。
            </p>
          )}
        </section>
      )
    }

    if (state === "success") {
      return (
        <section className="canvas-backup-dialog__result">
          <h3 className="canvas-backup-dialog__section-title">操作完成</h3>
          <button
            type="button"
            className="canvas-backup-dialog__primary"
            onClick={() => {
              setState("selecting")
              setStatus("可以继续管理备份")
            }}
          >
            返回备份
          </button>
        </section>
      )
    }

    if (state === "cancelled") {
      return (
        <section className="canvas-backup-dialog__result">
          <h3 className="canvas-backup-dialog__section-title">操作已取消</h3>
          <ResultActions retry={retryRef.current} />
        </section>
      )
    }

    return (
      <section className="canvas-backup-dialog__result">
        <h3 className="canvas-backup-dialog__section-title">操作未完成</h3>
        <p
          className="canvas-backup-dialog__alert"
          role="alert"
          aria-live="assertive"
        >
          {status}
        </p>
        <ResultActions retry={retryRef.current} />
      </section>
    )
  }

  function ResultActions({ retry }: { retry: (() => void) | null }) {
    return (
      <div className="canvas-backup-dialog__actions">
        {retry ? (
          <button
            type="button"
            className="canvas-backup-dialog__retry"
            onClick={retry}
          >
            重试
          </button>
        ) : null}
        <button
          type="button"
          className="canvas-backup-dialog__secondary"
          onClick={() => {
            setState("selecting")
            setStatus("可以创建备份或选择一个安全副本恢复")
          }}
        >
          返回备份
        </button>
      </div>
    )
  }
}

function AutomaticBackupSummary({
  backup,
}: {
  backup: StoredCanvasBackupSummary | undefined
}) {
  return (
    <div className="canvas-backup-dialog__automatic">
      <strong>最近已验证的自动备份</strong>
      {backup ? (
        <span>
          {formatDate(backup.createdAt)} · {formatRevision(backup.revision)}
        </span>
      ) : (
        <span>尚无已验证的自动备份</span>
      )}
    </div>
  )
}

function HistoryItem({
  backup,
  canDownload,
  onPreview,
  onDownload,
}: {
  backup: StoredCanvasBackupSummary
  canDownload: boolean
  onPreview: () => void
  onDownload: () => void
}) {
  const verified = backup.integrity === "verified"
  return (
    <li
      className="canvas-backup-dialog__history-item"
      data-integrity={backup.integrity}
    >
      <div className="canvas-backup-dialog__history-main">
        <strong>{reasonLabel(backup.reason)}</strong>
        <span className={`canvas-backup-dialog__badge is-${backup.integrity}`}>
          {integrityLabel(backup.integrity)}
        </span>
      </div>
      <div className="canvas-backup-dialog__history-meta">
        <span>{formatDate(backup.createdAt)}</span>
        <span>{formatBytes(backup.bytes)}</span>
        <span>{formatRevision(backup.revision)}</span>
      </div>
      {verified ? (
        <div className="canvas-backup-dialog__history-actions">
          <button type="button" onClick={onPreview}>
            预览恢复
          </button>
          {canDownload ? (
            <button type="button" onClick={onDownload}>
              下载
            </button>
          ) : null}
        </div>
      ) : (
        <p className="canvas-backup-dialog__history-warning">
          此备份未通过完整性校验，不能恢复
        </p>
      )}
    </li>
  )
}

function firstFocusable(root: HTMLElement | null) {
  return getFocusable(root)[0]
}

function getFocusable(root: HTMLElement | null) {
  if (!root) return []
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => !element.hasAttribute("hidden") && element.getAttribute("aria-hidden") !== "true"
  )
}

function progressMessage(phase: RestoreClientProgress, rollingBack: boolean) {
  if (rollingBack) {
    return phase === "verified"
      ? "回滚结果已通过版本校验"
      : "正在回滚并校验恢复前画布"
  }
  const messages: Record<RestoreClientProgress, string> = {
    parsing: "正在检查画布文档",
    "safety-backup": "正在创建恢复前安全备份",
    committing: "正在切换本机安全副本",
    loading: "正在将备份载入画布",
    "rolling-back": "恢复校验失败，正在安全回滚",
    verified: "恢复结果已通过版本校验",
  }
  return messages[phase]
}

function busyTitle(state: CanvasBackupDialogState) {
  if (state === "creating") return "正在创建备份"
  if (state === "previewing") return "正在预览备份"
  if (state === "rolling-back") return "正在回滚"
  return "正在恢复"
}

function reasonLabel(reason: StoredCanvasBackupSummary["reason"]) {
  if (reason === "automatic") return "自动备份"
  if (reason === "pre-restore") return "恢复前备份"
  return "手动备份"
}

function integrityLabel(integrity: StoredCanvasBackupSummary["integrity"]) {
  if (integrity === "verified") return "已验证"
  if (integrity === "corrupt") return "损坏"
  return "未验证"
}

function formatRevision(value: string | null | undefined) {
  if (!value || !/^[a-zA-Z0-9_-]{6,128}$/.test(value)) return "不可用"
  return value.length > 12 ? `${value.slice(0, 12)}…` : value
}

function formatDate(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return "时间不可用"
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return "大小不可用"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function safeErrorMessage(error: unknown, fallback: string) {
  if (error instanceof CanvasBackupClientError) {
    return safeDisplayText(error.message, fallback)
  }
  return fallback
}

function safeDisplayText(value: string, fallback: string) {
  const normalized = value.trim()
  if (!normalized || hasSensitiveText(normalized)) return fallback
  return normalized.slice(0, 240)
}

function hasSensitiveText(value: string) {
  return (
    /(?:^|\s|["'])[a-zA-Z]:[\\/]/.test(value) ||
    /(?:\\\\|file:\/\/|\/(?:Users|home|etc|var|private)\/)/i.test(value) ||
    /(?:^|[\s"'(])\/(?:[^/\s]+\/)+[^\s]*/.test(value) ||
    /\b(?:api[_ -]?key|secret|password|bearer|authorization|access[_ -]?token)\b/i.test(
      value
    )
  )
}

function isAbortError(error: unknown) {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (typeof error === "object" &&
      error !== null &&
      "name" in error &&
      error.name === "AbortError")
  )
}

function throwIfAborted(signal: AbortSignal) {
  if (!signal.aborted) return
  throw signal.reason instanceof Error
    ? signal.reason
    : new DOMException("Operation aborted", "AbortError")
}
