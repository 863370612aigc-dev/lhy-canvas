"use client"

import { SlidersHorizontal, X } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

import {
  IMAGE_ASPECT_RATIO_OPTIONS,
  IMAGE_COUNT_OPTIONS,
  IMAGE_QUALITY_OPTIONS,
  IMAGE_RESOLUTION_OPTIONS,
  normalizeImageGenerationSettings,
  type ImageGenerationSettings as ImageGenerationSettingsValue,
} from "@/lib/canvas/image-generation-settings"

type ImageGenerationSettingsProps = {
  readonly value: ImageGenerationSettingsValue
  readonly disabled?: boolean
  readonly onChange: (value: ImageGenerationSettingsValue) => void
}

const qualityLabels = { low: "低画质", standard: "标准画质", high: "高画质" } as const

export function ImageGenerationSettings({ value, disabled = false, onChange }: ImageGenerationSettingsProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popoverRef = useRef<HTMLElement | null>(null)
  const [position, setPosition] = useState<{ left: number; bottom: number } | null>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent | PointerEvent) => {
      if (event instanceof KeyboardEvent && event.key === "Escape") setOpen(false)
      if (event instanceof PointerEvent && !rootRef.current?.contains(event.target as Node) && !popoverRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("keydown", close)
    document.addEventListener("pointerdown", close)
    return () => {
      document.removeEventListener("keydown", close)
      document.removeEventListener("pointerdown", close)
    }
  }, [open])

  const update = (patch: Partial<ImageGenerationSettingsValue>) => {
    onChange(normalizeImageGenerationSettings({ ...value, ...patch }))
  }

  const toggle = () => {
    const nextOpen = !open
    if (nextOpen) {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (rect) {
        const width = Math.min(448, window.innerWidth - 32)
        setPosition({
          left: Math.max(16, Math.min(rect.right - width, window.innerWidth - width - 16)),
          bottom: Math.max(16, window.innerHeight - rect.top + 12),
        })
      }
    }
    setOpen(nextOpen)
  }

  return (
    <div className="image-generation-settings" ref={rootRef}>
      <button ref={triggerRef} type="button" aria-label="图片生成参数" aria-expanded={open} disabled={disabled} className="image-generation-settings__trigger" onClick={toggle}>
        <SlidersHorizontal size={14} />
        <span>{value.aspectRatio} · {qualityLabels[value.quality].replace("画质", "")} · {value.resolution} · {value.count}张</span>
      </button>
      {open && position && typeof document !== "undefined" && createPortal(
        <section ref={popoverRef} className="image-generation-settings__popover" role="dialog" aria-label="图片生成参数" style={{ left: position.left, bottom: position.bottom }}>
          <header><strong>图片生成参数</strong><button type="button" aria-label="关闭图片生成参数" onClick={() => setOpen(false)}><X size={15} /></button></header>
          <OptionGroup label="画质">
            {IMAGE_QUALITY_OPTIONS.map((quality) => <OptionButton key={quality} active={value.quality === quality} label={qualityLabels[quality]} onClick={() => update({ quality })} />)}
          </OptionGroup>
          <OptionGroup label="清晰度">
            {IMAGE_RESOLUTION_OPTIONS.map((resolution) => <OptionButton key={resolution} active={value.resolution === resolution} label={resolution} onClick={() => update({ resolution })} />)}
          </OptionGroup>
          <OptionGroup label="比例" className="image-generation-settings__ratios">
            {IMAGE_ASPECT_RATIO_OPTIONS.map((aspectRatio) => <OptionButton key={aspectRatio} active={value.aspectRatio === aspectRatio} label={aspectRatio} ariaLabel={`比例 ${aspectRatio}`} onClick={() => update({ aspectRatio })} />)}
          </OptionGroup>
          <OptionGroup label="生成数量">
            {IMAGE_COUNT_OPTIONS.map((count) => <OptionButton key={count} active={value.count === count} label={`${count}张`} ariaLabel={`生成 ${count} 张`} onClick={() => update({ count })} />)}
          </OptionGroup>
        </section>,
        document.body
      )}
    </div>
  )
}

function OptionGroup({ label, className, children }: { readonly label: string; readonly className?: string; readonly children: ReactNode }) {
  return <fieldset className={className}><legend>{label}</legend><div>{children}</div></fieldset>
}

function OptionButton({ active, label, ariaLabel, onClick }: { readonly active: boolean; readonly label: string; readonly ariaLabel?: string; readonly onClick: () => void }) {
  return <button type="button" aria-label={ariaLabel ?? label} aria-pressed={active} className={active ? "is-active" : undefined} onClick={onClick}>{label}</button>
}
