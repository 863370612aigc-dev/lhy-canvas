"use client"

import { useEffect, useId, useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { FolderOpenIcon } from "@hugeicons/core-free-icons"

import {
  CANVAS_WORKSPACE_PERSISTENCE_ERROR_EVENT,
  chooseCanvasWorkspace,
  getCanvasWorkspaceInfo,
  type CanvasWorkspaceOutcome,
  type CanvasWorkspacePersistenceErrorDetail,
} from "@/lib/canvas/workspace"

function outcomeMessage(result: CanvasWorkspaceOutcome) {
  if (result.message) return result.message
  if (result.outcome === "configured" && result.name) {
    return `当前工作空间：${result.name}`
  }
  if (result.outcome === "unconfigured") return "尚未选择文件存放位置"
  return "工作空间状态不可用"
}

export function CanvasWorkspaceEntry() {
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [workspace, setWorkspace] = useState<CanvasWorkspaceOutcome>()
  const [notice, setNotice] = useState("")
  const [persistenceError, setPersistenceError] = useState("")
  const statusId = useId()

  useEffect(() => {
    let active = true
    void getCanvasWorkspaceInfo().then((result) => {
      if (!active) return
      setWorkspace(result)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const showPersistenceError = (event: Event) => {
      const detail = (event as CustomEvent<CanvasWorkspacePersistenceErrorDetail>)
        .detail
      if (detail?.message) setPersistenceError(detail.message)
    }
    window.addEventListener(
      CANVAS_WORKSPACE_PERSISTENCE_ERROR_EVENT,
      showPersistenceError
    )
    return () =>
      window.removeEventListener(
        CANVAS_WORKSPACE_PERSISTENCE_ERROR_EVENT,
        showPersistenceError
      )
  }, [])

  const choose = async () => {
    setBusy(true)
    const result = await chooseCanvasWorkspace()
    if (result.outcome === "configured") {
      setWorkspace(result)
      setNotice("")
      setPersistenceError("")
    } else {
      setNotice(outcomeMessage(result))
      if (result.outcome === "lost-permission") {
        setWorkspace((current) => ({ ...result, name: current?.name ?? result.name }))
      }
    }
    setBusy(false)
  }

  const zipOnly = workspace?.capability === "zip-only"
  const status = workspace ? outcomeMessage(workspace) : "正在读取工作空间状态..."

  return (
    <div className="canvas-agent-workspace flex-col gap-2 text-center">
      <button
        type="button"
        onClick={() => void choose()}
        disabled={busy || loading || zipOnly}
        title="选择文件存放位置"
        aria-busy={busy}
        aria-describedby={statusId}
      >
        <HugeiconsIcon icon={FolderOpenIcon} size={18} strokeWidth={1.8} />
        <span>{busy ? "正在选择..." : "选择文件存放位置"}</span>
      </button>
      <div
        id={statusId}
        className="max-w-[320px] text-xs leading-5 text-[#9A9AA2]"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <span className="block">{status}</span>
        {notice && notice !== status ? <span className="block">{notice}</span> : null}
      </div>
      {persistenceError ? (
        <div
          className="max-w-[320px] text-xs leading-5 text-red-300"
          role="alert"
          aria-live="assertive"
        >
          {persistenceError}
        </div>
      ) : null}
    </div>
  )
}
