"use client"

import {
  useEffect,
  useRef,
  useState,
} from "react"
import { Cpu, FileImage, FileText, Maximize2, Play } from "lucide-react"

import { CanvasNodeHeader, CanvasNodeShell } from "./canvas-node-shell"
import { CanvasNodeResizeHandle, type CanvasNodeResizeDelta } from "./canvas-node-resize-handle"
import { TextNodeExpandedEditor } from "./text-node-expanded-editor"

type TextNodeCardProps = {
  mode: "starter" | "writing"
  content: string
  modelId: string
  modelChoices: readonly string[]
  onContentChange: (value: string) => void
  onModelChange: (value: string) => void
  onStartWriting: () => void
  onCreateTextToVideo: () => void
  onCreateImageToPrompt: () => void
  onResize?: (delta: CanvasNodeResizeDelta) => void
}

export function TextNodeCard({
  mode,
  content,
  modelId,
  modelChoices,
  onContentChange,
  onModelChange,
  onStartWriting,
  onCreateTextToVideo,
  onCreateImageToPrompt,
  onResize,
}: TextNodeCardProps) {
  const inlineTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const expandedTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const returnFocusRef = useRef<HTMLTextAreaElement | null>(null)
  const [expanded, setExpanded] = useState(false)
  const updateContent = (value: string) => {
    onContentChange(value)
  }

  const openExpanded = (focusTarget?: HTMLTextAreaElement | null) => {
    returnFocusRef.current = focusTarget ?? inlineTextareaRef.current
    setExpanded(true)
  }

  const closeExpanded = () => {
    setExpanded(false)
  }

  useEffect(() => {
    const target = expanded ? expandedTextareaRef.current : returnFocusRef.current
    if (!target) return
    queueMicrotask(() => target.focus())
  }, [expanded])

  const writingVisible = mode === "writing"

  const expandedEditor = expanded ? (
    <TextNodeExpandedEditor
      content={content}
      onContentChange={updateContent}
      onClose={closeExpanded}
      textareaRef={expandedTextareaRef}
    />
  ) : null

  return (
    <>
      <CanvasNodeShell
        kind="text"
        className={`text-node-card is-${mode}`}
        ariaLabel="AI 文本节点"
        header={
          <CanvasNodeHeader
            icon={<FileText size={16} />}
            title="文本节点"
            actions={writingVisible ? (
              <button
                data-canvas-node-interactive
                type="button"
                className="text-node-card__expand"
                aria-label="放大文本输入框"
                onClick={() => openExpanded()}
              >
                <Maximize2 size={15} />
              </button>
            ) : null}
          />
        }
        body={
          <>
            {!writingVisible ? (
              <div className="text-node-card__starter">
                <span className="text-node-card__starter-mark" aria-hidden="true">
                  <FileText size={42} />
                </span>
                <p>尝试：</p>
                <button data-canvas-node-interactive type="button" onClick={onStartWriting}>
                  <FileText size={15} />
                  自己编写内容
                </button>
                <button data-canvas-node-interactive type="button" onClick={onCreateTextToVideo}>
                  <Play size={15} />
                  文生视频
                </button>
                <button data-canvas-node-interactive type="button" onClick={onCreateImageToPrompt}>
                  <FileImage size={15} />
                  图片反推提示词
                </button>
              </div>
            ) : (
              <div className="text-node-card__writing">
                <textarea
                  ref={inlineTextareaRef}
                  className="text-node-card__editor"
                  aria-label="文本内容"
                  data-canvas-node-interactive
                  autoFocus
                  value={content}
                  placeholder="请编写内容，开始你的创作。"
                  onChange={(event) => updateContent(event.currentTarget.value)}
                  onDoubleClick={(event) => {
                    event.stopPropagation()
                    openExpanded(event.currentTarget)
                  }}
                />
              </div>
            )}
            {onResize ? <CanvasNodeResizeHandle ariaLabel="调整文本节点大小" onResize={onResize} /> : null}
          </>}
        footer={!writingVisible ? (
          <div className="text-node-card__footer">
            <label>
              <Cpu size={13} aria-hidden="true" />
              <span>模型</span>
              <select
                data-canvas-node-interactive
                aria-label="文本模型"
                value={modelId}
                onChange={(event) => onModelChange(event.currentTarget.value)}
              >
                {modelChoices.map((choice) => (
                  <option value={choice} key={choice}>{choice}</option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
      /> {expandedEditor}
    </>
  )
}
