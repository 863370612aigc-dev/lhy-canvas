"use client"

import { Check, ChevronDown } from "lucide-react"
import { createPortal } from "react-dom"
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from "react"

export type DarkSelectOption = Readonly<{ value: string; label: string; description?: string }>

type DarkSelectProps = {
  readonly ariaLabel: string
  readonly value: string
  readonly options: readonly DarkSelectOption[]
  readonly disabled?: boolean
  readonly showTriggerDescription?: boolean
  readonly placement?: "auto" | "up" | "down"
  readonly onChange: (value: string) => void
}

export function DarkSelect({ ariaLabel, value, options, disabled = false, showTriggerDescription = true, placement = "auto", onChange }: DarkSelectProps) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, options.findIndex((option) => option.value === value)))
  const [menuPlacement, setMenuPlacement] = useState<"up" | "down">(placement === "up" ? "up" : "down")
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({})
  const listboxId = useId()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const listboxRef = useRef<HTMLDivElement | null>(null)
  const selected = options.find((option) => option.value === value) ?? options[0]
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value))

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger || typeof window === "undefined") return
    const rect = trigger.getBoundingClientRect()
    const resolvedPlacement = placement === "auto"
      ? rect.bottom + Math.min(352, window.innerHeight * 0.48) > window.innerHeight && rect.top > window.innerHeight / 2
        ? "up"
        : "down"
      : placement
    const width = Math.max(rect.width, 320)
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8))
    setMenuPlacement(resolvedPlacement)
    setMenuStyle({
      left,
      width: Math.min(width, Math.max(0, window.innerWidth - 16)),
      ...(resolvedPlacement === "up"
        ? { bottom: Math.max(8, window.innerHeight - rect.top + 8) }
        : { top: Math.min(window.innerHeight - 8, rect.bottom + 8) }),
    })
  }, [placement])

  const closeMenu = () => {
    setOpen(false)
    queueMicrotask(() => triggerRef.current?.focus())
  }

  const openMenu = () => {
    setActiveIndex(selectedIndex)
    setOpen(true)
  }

  const choose = (index: number) => {
    const option = options[index]
    if (!option) return
    onChange(option.value)
    closeMenu()
  }

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Home", "End", "Enter", " "].includes(event.key)) {
        event.preventDefault()
        openMenu()
        if (event.key === "Home") setActiveIndex(0)
        if (event.key === "End") setActiveIndex(Math.max(0, options.length - 1))
      }
      return
    }
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setActiveIndex((index) => Math.min(options.length - 1, index + 1))
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setActiveIndex((index) => Math.max(0, index - 1))
    } else if (event.key === "Home") {
      event.preventDefault()
      setActiveIndex(0)
    } else if (event.key === "End") {
      event.preventDefault()
      setActiveIndex(Math.max(0, options.length - 1))
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      choose(activeIndex)
    } else if (event.key === "Escape") {
      event.preventDefault()
      closeMenu()
    }
  }

  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent | PointerEvent) => {
      if (event instanceof KeyboardEvent && event.key === "Escape") {
        closeMenu()
        return
      }
      if (
        event instanceof PointerEvent &&
        !rootRef.current?.contains(event.target as Node) &&
        !listboxRef.current?.contains(event.target as Node)
      ) closeMenu()
    }
    document.addEventListener("keydown", close)
    document.addEventListener("pointerdown", close)
    return () => {
      document.removeEventListener("keydown", close)
      document.removeEventListener("pointerdown", close)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open) return
    updateMenuPosition()
    const reposition = () => updateMenuPosition()
    window.addEventListener("resize", reposition)
    window.addEventListener("scroll", reposition, true)
    return () => {
      window.removeEventListener("resize", reposition)
      window.removeEventListener("scroll", reposition, true)
    }
  }, [open, updateMenuPosition])

  const listbox = open ? (
    <div
      id={listboxId}
      ref={listboxRef}
      role="listbox"
      aria-label={ariaLabel}
      aria-activedescendant={`${listboxId}-option-${activeIndex}`}
      data-placement={menuPlacement}
      className="dark-select__listbox"
      style={menuStyle}
    >
      {options.map((option, index) => (
        <button
          key={option.value}
          id={`${listboxId}-option-${index}`}
          type="button"
          role="option"
          aria-selected={option.value === value}
          tabIndex={index === activeIndex ? 0 : -1}
          aria-label={option.label}
          title={option.value}
          className="dark-select__option"
          onMouseEnter={() => setActiveIndex(index)}
          onClick={() => choose(index)}
        >
          <span><strong>{option.label}</strong>{option.description && <small>{option.description}</small>}</span>
          {option.value === value && <Check size={14} />}
        </button>
      ))}
    </div>
  ) : null

  return (
    <div className="dark-select" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-haspopup="listbox"
        aria-activedescendant={open ? `${listboxId}-option-${activeIndex}` : undefined}
        disabled={disabled}
        className="dark-select__trigger"
        title={selected?.value ?? value}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleTriggerKeyDown}
      >
        <span><strong>{selected?.label ?? value}</strong>{showTriggerDescription && selected?.description && <small>{selected.description}</small>}</span>
        <ChevronDown size={15} />
      </button>
      {typeof document !== "undefined" && listbox ? createPortal(listbox, document.body) : listbox}
    </div>
  )
}
