"use client"

import { useEffect, useRef, useState, type KeyboardEvent } from "react"

import {
  CanvasNodeResizeHandle,
  type CanvasNodeResizeDelta,
} from "./canvas-node-resize-handle"

type AgentPromptCardProps = {
  readonly content: string
  readonly onCommit: (content: string) => void
  readonly onResize?: (delta: CanvasNodeResizeDelta) => void
}

function AgentPromptDocument({ content }: { readonly content: string }) {
  return (
    <div className="asui-agent-prompt-document">
      {content.split("\n").map((line, index) => {
        const headingLevel = line.match(/^(#{1,3})\s+(.+)$/)
        if (headingLevel) {
          const Tag = headingLevel[1].length === 1
            ? "h2"
            : headingLevel[1].length === 2
              ? "h3"
              : "h4"
          return <Tag key={`${index}-${line}`}>{headingLevel[2]}</Tag>
        }
        if (line.startsWith("- ")) {
          return <p className="is-list-item" key={`${index}-${line}`}>{line.slice(2)}</p>
        }
        return line
          ? <p key={`${index}-${line}`}>{line}</p>
          : <span className="asui-agent-prompt-spacer" key={`spacer-${index}`} aria-hidden="true" />
      })}
    </div>
  )
}

export function AgentPromptCard({ content, onCommit, onResize }: AgentPromptCardProps) {
  const editorRef = useRef<HTMLTextAreaElement | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(content)

  useEffect(() => {
    if (!editing) return
    queueMicrotask(() => {
      editorRef.current?.focus()
      editorRef.current?.setSelectionRange(0, editorRef.current.value.length)
    })
  }, [editing])

  const commit = () => {
    onCommit(draft)
    setEditing(false)
  }

  const cancel = () => {
    setDraft(content)
    setEditing(false)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation()
    if (event.key === "Escape") {
      event.preventDefault()
      cancel()
      return
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      commit()
    }
  }

  return (
    <article
      className="asui-agent-prompt-card"
      aria-label="Agent 画布文本"
      data-canvas-node-interactive
      onDoubleClick={(event) => {
        event.stopPropagation()
        setDraft(content)
        setEditing(true)
      }}
    >
      {editing ? (
        <textarea
          ref={editorRef}
          className="asui-agent-prompt-editor"
          aria-label="编辑 Agent 画布文本"
          data-canvas-node-interactive
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={handleKeyDown}
          onBlur={commit}
        />
      ) : (
        <AgentPromptDocument content={content} />
      )}
      {onResize ? (
        <CanvasNodeResizeHandle
          ariaLabel="调整 Agent 文本框大小"
          onResize={onResize}
        />
      ) : null}
    </article>
  )
}
