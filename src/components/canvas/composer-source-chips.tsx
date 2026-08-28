"use client"

import { HugeiconsIcon } from "@hugeicons/react"
import type { IconSvgElement } from "@hugeicons/react"
import {
  AiVideoIcon,
  AudioWave01Icon,
  Image01Icon,
  Legal01Icon,
  ParagraphIcon,
} from "@hugeicons/core-free-icons"
import { X } from "lucide-react"

import type { ComposerSource, ComposerSourceKind } from "@/lib/canvas/composer-sources"

const KIND_ICONS: Readonly<Record<ComposerSourceKind, IconSvgElement>> = {
  text: ParagraphIcon,
  script: Legal01Icon,
  image: Image01Icon,
  video: AiVideoIcon,
  audio: AudioWave01Icon,
}

export type ComposerSourceChipsProps = {
  readonly sources: readonly ComposerSource[]
  readonly onRemove?: (id: string) => void
}

export function ComposerSourceChips({ sources, onRemove }: ComposerSourceChipsProps) {
  if (sources.length === 0) return null

  return (
    <div className="composer-source-chips" aria-label="本次生成引用的内容">
      {sources.map((source) => {
        const title = source.detail ? `${source.index}. ${source.label} · ${source.detail}` : `${source.index}. ${source.label}`

        return (
          <span
            className="composer-source-chip"
            key={source.id}
            data-kind={source.kind}
            data-state={source.state}
            title={title}
          >
            <span className="composer-source-chip__tile" aria-hidden="true">
              {source.previewSrc ? (
                source.kind === "video" ? (
                  <video src={source.previewSrc} muted playsInline preload="metadata" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={source.previewSrc} alt="" />
                )
              ) : (
                <HugeiconsIcon icon={KIND_ICONS[source.kind]} size={18} strokeWidth={1.7} />
              )}
            </span>
            <span className="composer-source-chip__index" aria-hidden="true">
              {source.index}
            </span>
            <span className="sr-only">{title}</span>
            {source.removable && onRemove ? (
              <button
                type="button"
                className="composer-source-chip__remove"
                aria-label={`移除引用 ${source.index}`}
                onClick={() => onRemove(source.id)}
              >
                <X className="size-3" />
              </button>
            ) : null}
          </span>
        )
      })}
    </div>
  )
}
