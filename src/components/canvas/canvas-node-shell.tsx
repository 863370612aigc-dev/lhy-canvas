"use client"

import type { KeyboardEvent, PointerEvent, ReactNode } from "react"

export const CANVAS_NODE_INTERACTIVE_SELECTOR = "button, input, textarea, select, [data-canvas-node-interactive]"

export type CanvasNodeKind = "text" | "image" | "video" | "script"

export type CanvasNodeStatus = {
  readonly label: string
  readonly tone: "neutral" | "connected" | "stale" | "error"
}

export type CanvasNodeHeaderProps = {
  readonly as?: "header" | "div"
  readonly dragHandle?: boolean
  readonly icon?: ReactNode
  readonly title: ReactNode
  readonly subtitle?: ReactNode
  readonly status?: CanvasNodeStatus | null
  readonly actions?: ReactNode
}

export type CanvasNodeShellProps = {
  readonly kind: CanvasNodeKind
  readonly className?: string
  readonly ariaLabel?: string
  readonly header: ReactNode
  readonly body: ReactNode
  readonly footer?: ReactNode
}

function hasRenderableSlot<T>(value: T): value is Exclude<T, null | undefined | false> {
  return value !== null && value !== undefined && value !== false
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(CANVAS_NODE_INTERACTIVE_SELECTOR))
}

function stopInteractivePointer(event: PointerEvent<HTMLElement>): void {
  if (isInteractiveTarget(event.target)) event.stopPropagation()
}

function stopInteractiveKey(event: KeyboardEvent<HTMLElement>): void {
  if (isInteractiveTarget(event.target)) event.stopPropagation()
}

function interactiveHandlers() {
  return {
    onPointerDown: stopInteractivePointer,
    onKeyDown: stopInteractiveKey,
  }
}

export function CanvasNodeHeader({
  as: element = "header",
  dragHandle = true,
  icon,
  title,
  subtitle,
  status,
  actions,
}: CanvasNodeHeaderProps) {
  const HeaderElement = element
  const dragHandleProps = dragHandle ? { "data-canvas-node-drag-handle": true } : {}

  return (
    <HeaderElement
      className={`canvas-node-header${dragHandle ? "" : " is-passive"}`}
      {...dragHandleProps}
      {...interactiveHandlers()}
    >
      {hasRenderableSlot(icon) ? <span className="canvas-node-header__icon" aria-hidden="true">{icon}</span> : null}
      <span className="canvas-node-header__identity">
        <strong className="canvas-node-header__title">{title}</strong>
        {hasRenderableSlot(subtitle) ? <small className="canvas-node-header__subtitle">{subtitle}</small> : null}
      </span>
      {hasRenderableSlot(status) ? (
        <span
          className="canvas-node-header__status"
          data-status-tone={status.tone}
          role="status"
          aria-label={status.label}
        >
          {status.label}
        </span>
      ) : null}
      {hasRenderableSlot(actions) ? <span className="canvas-node-header__actions">{actions}</span> : null}
    </HeaderElement>
  )
}

export function CanvasNodeShell({ kind, className, ariaLabel, header, body, footer }: CanvasNodeShellProps) {
  return (
    <section
      className={`canvas-node-shell${className ? ` ${className}` : ""}`}
      data-node-kind={kind}
      aria-label={ariaLabel}
      {...interactiveHandlers()}
    >
      {header}
      <div className="canvas-node-shell__body">{body}</div>
      {hasRenderableSlot(footer) ? <footer className="canvas-node-shell__footer">{footer}</footer> : null}
    </section>
  )
}
