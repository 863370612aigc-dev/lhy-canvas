"use client"

import { type CSSProperties, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { BorderBeam } from "border-beam"
import { ArrowUp, LoaderCircle, Maximize2, Sparkles, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { DarkSelect, type DarkSelectOption } from "@/components/ui/dark-select"
import { Textarea } from "@/components/ui/textarea"
import { ComposerSourceChips } from "./composer-source-chips"
import {
  buildComposerSources,
  type ComposerTextSource,
} from "@/lib/canvas/composer-sources"

export const TEXT_COMPOSER_PLACEHOLDER =
  "写下你想讲的故事、场景或角色设定。例如：一个来自未来的机器人，在城市屋顶看星星。"
export const TEXT_REVISION_PLACEHOLDER =
  "输入修改意见，例如：改成黄昏，把镜头拉近，保留机器人设定。"

function textModelCapability(modelId: string) {
  return /(?:gpt|deepseek|claude|gemini|qwen|llama|mistral|glm|command|phi|instruct|chat)/i.test(modelId)
    ? "文本生成"
    : "文本模型"
}

export type TextNodeComposerStatus = "idle" | "generating" | "error"

export type TextNodeComposerProps = {
  readonly x: number
  readonly y: number
  readonly width?: number
  readonly prompt: string
  readonly status: TextNodeComposerStatus
  readonly statusDetail?: string
  readonly modelId: string
  readonly availableModels?: readonly string[]
  readonly currentContent?: string
  readonly linkedTextSources?: readonly ComposerTextSource[]
  readonly onPromptChange: (value: string) => void
  readonly onModelChange?: (value: string) => void
  readonly onGenerate: () => void
}

export function TextNodeComposer({
  x,
  y,
  width,
  prompt,
  status,
  statusDetail,
  modelId,
  availableModels = [],
  currentContent = "",
  linkedTextSources = [],
  onPromptChange,
  onModelChange,
  onGenerate,
}: TextNodeComposerProps) {
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null)
  const [isPromptExpanded, setIsPromptExpanded] = useState(false)
  const isBusy = status === "generating"
  const currentTextSource: readonly ComposerTextSource[] = currentContent.trim()
    ? [{ id: "current-text", label: "当前文本", excerpt: currentContent, state: "fresh" }]
    : []
  const sources = buildComposerSources({ linkedText: [...currentTextSource, ...linkedTextSources] })
  const modelChoices = [...new Set([modelId, ...availableModels.map((model) => model.trim())])].filter(Boolean)
  const modelOptions: readonly DarkSelectOption[] = modelChoices.map((model) => ({
    value: model,
    label: model,
    description: textModelCapability(model),
  }))
  // External upstream text is a usable brief on its own. The node's current
  // result is context for a revision, not a reason to spend another request.
  const hasUsableLinkedText = linkedTextSources.some((source) => Boolean(source.excerpt?.trim()))
  const canSubmit = !isBusy && (Boolean(prompt.trim()) || hasUsableLinkedText)
  const placeholder = currentContent.trim() ? TEXT_REVISION_PLACEHOLDER : TEXT_COMPOSER_PLACEHOLDER

  useEffect(() => {
    if (!isPromptExpanded) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      setIsPromptExpanded(false)
      queueMicrotask(() => promptInputRef.current?.focus())
    }
    document.addEventListener("keydown", closeOnEscape)
    return () => document.removeEventListener("keydown", closeOnEscape)
  }, [isPromptExpanded])

  const floatingStyle: CSSProperties = {
    position: "absolute",
    left: x,
    top: y,
    width: width ?? 640,
    maxWidth: "calc(100% - 2rem)",
  }

  const expandedPrompt = isPromptExpanded && typeof document !== "undefined"
    ? createPortal(
        <div className="canvas-editor-overlay" role="dialog" aria-modal="true" aria-label="放大文本 Prompt 输入框">
          <section className="canvas-editor-overlay__surface">
            <header>
              <strong>文本 Prompt</strong>
              <button
                type="button"
                aria-label="关闭放大文本 Prompt 输入框"
                onClick={() => {
                  setIsPromptExpanded(false)
                  queueMicrotask(() => promptInputRef.current?.focus())
                }}
              >
                <X size={18} />
              </button>
            </header>
            <textarea
              autoFocus
              aria-label="放大文本 Prompt"
              value={prompt}
              placeholder={placeholder}
              onChange={(event) => onPromptChange(event.currentTarget.value)}
            />
          </section>
        </div>,
        document.body
      )
    : null

  return (
    <>
      <aside
        className="generation-panel-floating text-node-composer"
        style={floatingStyle}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <BorderBeam
          size="md"
          colorVariant="colorful"
          strength={0.67}
          borderRadius={30}
          className="generation-panel-composer-beam"
        >
          <div className="generation-panel-composer generation-panel-composer--floating">
            <ComposerSourceChips sources={sources} />
            <div className="generation-panel-prompt-wrap">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className="generation-panel-expand-button"
                aria-label="放大文本 Prompt 输入框"
                title="放大输入"
                onClick={() => setIsPromptExpanded(true)}
              >
                <Maximize2 className="size-3.5" />
              </Button>
              <Textarea
                ref={promptInputRef}
                id="text-node-prompt-floating"
                aria-label="文本 Prompt"
                value={prompt}
                onChange={(event) => onPromptChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  if (canSubmit) onGenerate()
                }}
                placeholder={placeholder}
                className="generation-panel-prompt field-sizing-fixed"
              />
              {statusDetail ? (
                <p
                  className={`generation-panel-status-message${
                    status === "error" ? " is-missing" : " bg-muted text-muted-foreground"
                  }`}
                  role="status"
                >
                  {statusDetail}
                </p>
              ) : null}
            </div>

            <div className="generation-panel-footer">
              <div
                className="generation-panel-bottom-item generation-panel-model-item font-medium"
                title={modelId}
              >
                <Sparkles className="size-3.5" />
                <DarkSelect
                  ariaLabel="文本节点模型"
                  value={modelId}
                  options={modelOptions}
                  showTriggerDescription={false}
                  placement="up"
                  disabled={isBusy || !onModelChange}
                  onChange={(nextModel) => onModelChange?.(nextModel)}
                />
              </div>
              <Button
                type="button"
                size="icon"
                className="generation-panel-send-button"
                onClick={onGenerate}
                disabled={!canSubmit}
                aria-label="生成文本"
              >
                {isBusy ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <ArrowUp className="size-4" />
                )}
              </Button>
            </div>
          </div>
        </BorderBeam>
      </aside>
      {expandedPrompt}
    </>
  )
}
