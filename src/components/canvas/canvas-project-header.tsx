"use client"

import Image from "next/image"
import { Check, ChevronDown, Plus, X } from "lucide-react"
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"

import { normalizeProjectName } from "@/lib/canvas/project-metadata"

type CanvasProjectHeaderProps = {
  readonly projectName: string
  readonly canvasName: string
  readonly canvases: readonly string[]
  readonly onProjectNameChange: (value: string) => void
  readonly onCanvasChange: (value: string) => void
  readonly onAddCanvas: () => void
}

export function CanvasProjectHeader(props: CanvasProjectHeaderProps) {
  const { projectName, canvasName, canvases, onProjectNameChange, onCanvasChange, onAddCanvas } = props
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(projectName)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: globalThis.KeyboardEvent | PointerEvent) => {
      if (event instanceof globalThis.KeyboardEvent && event.key === "Escape") setOpen(false)
      if (event instanceof PointerEvent && !rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("keydown", close)
    document.addEventListener("pointerdown", close)
    return () => {
      document.removeEventListener("keydown", close)
      document.removeEventListener("pointerdown", close)
    }
  }, [open])

  const commit = () => {
    onProjectNameChange(normalizeProjectName(draft))
    setEditing(false)
  }
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") commit()
    if (event.key === "Escape") setEditing(false)
  }
  const beginEditing = () => {
    setDraft(projectName)
    setEditing(true)
  }
  const stopControlPointer = (event: ReactPointerEvent<HTMLElement>) => {
    const target = event.target
    if (target instanceof Element && target.closest("button, input, select, textarea")) {
      event.stopPropagation()
    }
  }

  return (
    <header className="canvas-project-header" aria-label="项目头部" ref={rootRef} onPointerDown={stopControlPointer}>
      <Image src="/brand/logo-badge.png" alt="LHY Canvas" width={28} height={28} priority />
      {editing ? (
        <input data-canvas-node-interactive autoFocus aria-label="项目名称" value={draft} onChange={(event) => setDraft(event.currentTarget.value)} onBlur={commit} onKeyDown={handleKeyDown} />
      ) : (
        <button data-canvas-node-interactive type="button" className="canvas-project-header__name" aria-label={`重命名项目：${projectName}`} onClick={beginEditing} onDoubleClick={beginEditing}>{projectName}</button>
      )}
      <button data-canvas-node-interactive type="button" className="canvas-project-header__menu-trigger" aria-label="项目与画布" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        <span>{canvasName}</span><ChevronDown size={14} />
      </button>
      {open && (
        <div className="canvas-project-header__menu" role="menu" aria-label="画布">
          <header><strong>画布</strong><button data-canvas-node-interactive type="button" aria-label="关闭画布菜单" onClick={() => setOpen(false)}><X size={14} /></button></header>
          {canvases.map((name) => (
            <button data-canvas-node-interactive key={name} type="button" role="menuitem" aria-label={name} onClick={() => onCanvasChange(name)}>
              <span>{name}</span>{name === canvasName && <Check size={14} />}
            </button>
          ))}
          <button data-canvas-node-interactive type="button" className="canvas-project-header__add" aria-label="新增画布" onClick={onAddCanvas}><Plus size={14} />新增画布</button>
        </div>
      )}
    </header>
  )
}
