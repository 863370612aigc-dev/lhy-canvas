"use client"

import { createPortal } from "react-dom"
import { Bold, Italic, List, X } from "lucide-react"
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from "react"

type TextNodeExpandedEditorProps = {
  readonly content: string
  readonly onContentChange: (value: string) => void
  readonly onClose: () => void
  readonly textareaRef: RefObject<HTMLTextAreaElement | null>
}

const FOCUSABLE_SELECTOR = "button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])"

export function TextNodeExpandedEditor({ content, onContentChange, onClose, textareaRef }: TextNodeExpandedEditorProps) {
  if (typeof document === "undefined") return null

  const updateContent = (value: string) => onContentChange(value)
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== "Tab") return

    const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (!first || !last) return
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div
      className="canvas-editor-overlay canvas-editor-overlay--text"
      role="dialog"
      aria-modal="true"
      aria-label="放大文本输入框"
      onKeyDown={handleKeyDown}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <section className="canvas-editor-overlay__surface canvas-editor-overlay__surface--text">
        <header>
          <strong>文本内容</strong>
          <button data-canvas-node-interactive type="button" aria-label="关闭放大文本输入框" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="text-editor-toolbar" role="toolbar" aria-label="文本格式">
          <FormatButton label="一级标题" text="H1" onClick={() => updateContent(prefixLine(content, "# "))} />
          <FormatButton label="二级标题" text="H2" onClick={() => updateContent(prefixLine(content, "## "))} />
          <FormatButton label="三级标题" text="H3" onClick={() => updateContent(prefixLine(content, "### "))} />
          <FormatButton label="加粗" icon={<Bold size={16} />} onClick={() => updateContent(wrapText(content, "**"))} />
          <FormatButton label="斜体" icon={<Italic size={16} />} onClick={() => updateContent(wrapText(content, "*"))} />
          <FormatButton label="列表" icon={<List size={16} />} onClick={() => updateContent(prefixLine(content, "- "))} />
        </div>
        <textarea
          ref={textareaRef}
          autoFocus
          aria-label="放大文本内容"
          data-canvas-node-interactive
          value={content}
          placeholder="输入内容…"
          onChange={(event) => updateContent(event.currentTarget.value)}
        />
      </section>
    </div>,
    document.body
  )
}

function prefixLine(value: string, prefix: string): string {
  return `${prefix}${value.replace(/^#+\s+|^-\s+/, "")}`
}

function wrapText(value: string, token: string): string {
  return `${token}${value}${token}`
}

function FormatButton({ label, text, icon, onClick }: { readonly label: string; readonly text?: string; readonly icon?: ReactNode; readonly onClick: () => void }) {
  return <button data-canvas-node-interactive type="button" aria-label={label} onClick={onClick}>{icon ?? text}</button>
}
