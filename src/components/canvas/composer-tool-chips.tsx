"use client"

import { HugeiconsIcon } from "@hugeicons/react"
import type { IconSvgElement } from "@hugeicons/react"
import { HighlighterIcon, PaintBoardIcon, PlusSignIcon } from "@hugeicons/core-free-icons"

import type { ComposerTool, ComposerToolId } from "@/lib/canvas/composer-tools"

const TOOL_ICONS: Readonly<Record<ComposerToolId, IconSvgElement>> = {
  reference: PlusSignIcon,
  annotate: HighlighterIcon,
  style: PaintBoardIcon,
}

export type ComposerToolChipsProps = {
  readonly tools: readonly ComposerTool[]
  readonly onSelect: (id: ComposerToolId) => void
}

export function ComposerToolChips({ tools, onSelect }: ComposerToolChipsProps) {
  if (tools.length === 0) return null

  return (
    <div className="composer-tool-chips" role="group" aria-label="生成前的准备">
      {tools.map((tool) => (
        <button
          key={tool.id}
          type="button"
          className={`composer-tool-chip${tool.available ? "" : " is-disabled"}`}
          data-tool={tool.id}
          disabled={!tool.available}
          title={tool.available ? tool.description : (tool.reason ?? tool.description)}
          aria-label={tool.available ? `${tool.label} · ${tool.description}` : `${tool.label} · ${tool.reason ?? tool.description}`}
          onClick={() => onSelect(tool.id)}
        >
          <HugeiconsIcon icon={TOOL_ICONS[tool.id]} size={14} strokeWidth={2} aria-hidden="true" />
          <span>{tool.label}</span>
        </button>
      ))}
    </div>
  )
}
