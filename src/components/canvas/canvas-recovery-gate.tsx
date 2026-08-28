"use client"

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react"
import { createPortal } from "react-dom"

import type { UntouchedCanvasComparison } from "@/lib/canvas-backup/current-state"
import type { RestoreJournal } from "@/lib/canvas-backup/restore-contract"

export type CanvasRecoveryComparison = Extract<
  UntouchedCanvasComparison,
  { status: "browser-new" | "conflict" }
>

export type CanvasRecoveryAction =
  | "use-browser"
  | "use-server"
  | "continue"
  | "rollback"

export type CanvasRecoveryGateProps = {
  readonly comparison: CanvasRecoveryComparison | null
  readonly pendingRestore: RestoreJournal | null
  readonly busyAction?: CanvasRecoveryAction | null
  readonly onUseBrowser: () => void | Promise<void>
  readonly onUseServer: () => void | Promise<void>
  readonly onContinueRestore: () => void | Promise<void>
  readonly onRollbackRestore: () => void | Promise<void>
}

type RecoveryChoice = {
  readonly action: CanvasRecoveryAction
  readonly label: string
  readonly busyLabel: string
  readonly retryLabel: string
  readonly callback: () => void | Promise<void>
}

const FOCUSABLE = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",")

function errorMessage(error: unknown) {
  return error instanceof Error && error.message.trim()
    ? error.message
    : "恢复操作失败，请重试"
}

export function CanvasRecoveryGate({
  comparison,
  pendingRestore,
  busyAction = null,
  onUseBrowser,
  onUseServer,
  onContinueRestore,
  onRollbackRestore,
}: CanvasRecoveryGateProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const [localBusyAction, setLocalBusyAction] =
    useState<CanvasRecoveryAction | null>(null)
  const [failedAction, setFailedAction] =
    useState<CanvasRecoveryAction | null>(null)
  const [failure, setFailure] = useState("")
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const titleId = useId()
  const descriptionId = useId()
  const failureId = useId()
  const blocked = Boolean(pendingRestore || comparison)
  const activeBusyAction = busyAction ?? localBusyAction

  const choices: readonly RecoveryChoice[] = pendingRestore
    ? [
        {
          action: "continue",
          label: "继续恢复",
          busyLabel: "正在继续恢复…",
          retryLabel: "重试继续恢复",
          callback: onContinueRestore,
        },
        {
          action: "rollback",
          label: "回滚",
          busyLabel: "正在回滚…",
          retryLabel: "重试回滚",
          callback: onRollbackRestore,
        },
      ]
    : comparison?.status === "browser-new"
      ? [
          {
            action: "use-browser",
            label: "使用浏览器画布",
            busyLabel: "正在保存浏览器画布…",
            retryLabel: "重试使用浏览器画布",
            callback: onUseBrowser,
          },
        ]
      : comparison?.status === "conflict" && comparison.reason === "browser-empty"
        ? [
            {
              action: "use-server",
              label: "恢复本机安全副本",
              busyLabel: "正在恢复本机安全副本…",
              retryLabel: "重试恢复本机安全副本",
              callback: onUseServer,
            },
          ]
        : comparison?.status === "conflict"
        ? [
            {
              action: "use-browser",
              label: "使用浏览器画布",
              busyLabel: "正在使用浏览器画布…",
              retryLabel: "重试使用浏览器画布",
              callback: onUseBrowser,
            },
            {
              action: "use-server",
              label: "使用本机安全副本",
              busyLabel: "正在载入本机安全副本…",
              retryLabel: "重试使用本机安全副本",
              callback: onUseServer,
            },
          ]
        : []

  const runChoice = useCallback(
    async (choice: RecoveryChoice) => {
      if (activeBusyAction) return
      setFailure("")
      setFailedAction(null)
      setLocalBusyAction(choice.action)
      try {
        await choice.callback()
      } catch (error) {
        setFailure(errorMessage(error))
        setFailedAction(choice.action)
      } finally {
        setLocalBusyAction(null)
      }
    },
    [activeBusyAction]
  )

  useEffect(() => {
    if (!blocked) return
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog = dialogRef.current
    const first = dialog?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? dialog)?.focus()
    return () => {
      if (restoreFocusRef.current?.isConnected) restoreFocusRef.current.focus()
      restoreFocusRef.current = null
    }
  }, [blocked, pendingRestore, comparison])

  useEffect(() => {
    if (!blocked) return
    const keepFocusInside = (event: FocusEvent) => {
      const dialog = dialogRef.current
      if (!dialog || dialog.contains(event.target as Node)) return
      ;(dialog.querySelector<HTMLElement>(FOCUSABLE) ?? dialog).focus()
    }
    document.addEventListener("focusin", keepFocusInside)
    return () => document.removeEventListener("focusin", keepFocusInside)
  }, [blocked])

  const trapKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (event.key !== "Tab") return

    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []
    )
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

  if (!blocked) return null

  const title = pendingRestore
    ? "恢复尚未完成"
    : comparison?.status === "browser-new"
      ? "确认首次画布保存"
      : comparison?.status === "conflict" && comparison.reason === "browser-empty"
        ? "恢复本机安全副本"
        : "选择要保留的画布"
  const description = pendingRestore
    ? "上次恢复在完成校验前中断。继续恢复会把目标备份载入浏览器；回滚会恢复到操作前保存的画布。在处理完成前，画布编辑与自动保存保持暂停。"
    : comparison?.status === "browser-new"
      ? "浏览器中有尚未写入本机安全副本的画布。确认后，浏览器中的当前画布会成为本机安全副本，随后才会启用编辑与自动保存。"
      : comparison?.status === "conflict" && comparison.reason === "browser-empty"
        ? "浏览器中没有当前项目的画布，本机仍保留安全副本。恢复并校验完成后会自动启用编辑与保存。"
        : "浏览器中有未同步的画布，本机也有一份安全副本，两份画布内容不同。在选择前，画布编辑与自动保存保持暂停。"
  const status = activeBusyAction
    ? choices.find(({ action }) => action === activeBusyAction)?.busyLabel ??
      "正在处理恢复操作…"
    : ""

  return createPortal(
    <div
      className="canvas-recovery-gate"
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
    >
      <div
        className="canvas-recovery-gate__backdrop"
        aria-hidden="true"
        onMouseDown={(event) => event.preventDefault()}
      />
      <div
        ref={dialogRef}
        className="canvas-recovery-gate__dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={`${descriptionId}${failure ? ` ${failureId}` : ""}`}
        aria-busy={Boolean(activeBusyAction)}
        tabIndex={-1}
        onKeyDown={trapKeyboard}
      >
        <h2 id={titleId} className="canvas-recovery-gate__title">
          {title}
        </h2>
        <p id={descriptionId} className="canvas-recovery-gate__description">
          {description}
        </p>

        {comparison?.status === "conflict" && comparison.reason === "revision-mismatch" && !pendingRestore ? (
          <ul className="canvas-recovery-gate__impact-list">
            <li>
              使用浏览器画布：本机安全副本将被浏览器当前内容替换。
            </li>
            <li>
              使用本机安全副本：浏览器当前画布将被本机安全副本替换。
            </li>
          </ul>
        ) : null}

        {failure ? (
          <p
            id={failureId}
            className="canvas-recovery-gate__error"
            role="alert"
          >
            {failure}
          </p>
        ) : null}

        {status ? (
          <p className="canvas-recovery-gate__status" role="status" aria-live="polite">
            {status}
          </p>
        ) : null}

        <div className="canvas-recovery-gate__actions">
          {choices.map((choice) => {
            const isBusy = activeBusyAction === choice.action
            const label =
              failedAction === choice.action
                ? choice.retryLabel
                : isBusy
                  ? choice.busyLabel
                  : choice.label
            return (
              <button
                key={choice.action}
                type="button"
                className={`canvas-recovery-gate__action canvas-recovery-gate__action--${choice.action}`}
                disabled={Boolean(activeBusyAction)}
                aria-busy={isBusy}
                onClick={() => void runChoice(choice)}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>
    </div>,
    document.body
  )
}
