"use client"

import { Check, ChevronDown } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"

export type DarkSelectOption = Readonly<{ value: string; label: string; description?: string }>

type DarkSelectProps = {
  readonly ariaLabel: string
  readonly value: string
  readonly options: readonly DarkSelectOption[]
  readonly disabled?: boolean
  readonly onChange: (value: string) => void
}

export function DarkSelect({ ariaLabel, value, options, disabled = false, onChange }: DarkSelectProps) {
  const [open, setOpen] = useState(false)
  const listboxId = useId()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const selected = options.find((option) => option.value === value) ?? options[0]

  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent | PointerEvent) => {
      if (event instanceof KeyboardEvent && event.key === "Escape") setOpen(false)
      if (event instanceof PointerEvent && !rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("keydown", close)
    document.addEventListener("pointerdown", close)
    return () => {
      document.removeEventListener("keydown", close)
      document.removeEventListener("pointerdown", close)
    }
  }, [open])

  return (
    <div className="dark-select" ref={rootRef}>
      <button type="button" role="combobox" aria-label={ariaLabel} aria-expanded={open} aria-controls={listboxId} disabled={disabled} className="dark-select__trigger" onClick={() => setOpen((current) => !current)}>
        <span><strong>{selected?.label ?? value}</strong>{selected?.description && <small>{selected.description}</small>}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div id={listboxId} role="listbox" aria-label={ariaLabel} className="dark-select__listbox">
          {options.map((option) => (
            <button key={option.value} type="button" role="option" aria-selected={option.value === value} aria-label={option.label} onClick={() => { onChange(option.value); setOpen(false) }}>
              <span><strong>{option.label}</strong>{option.description && <small>{option.description}</small>}</span>
              {option.value === value && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
