"use client"

import { HugeiconsIcon } from "@hugeicons/react"
import { SidebarLeft01Icon } from "@hugeicons/core-free-icons"

type CanvasAgentReopenHandleProps = {
  /** True once the assistant panel is collapsed. */
  readonly visible: boolean
  /** Assistant name, e.g. "画布 Agent" or "Codex". */
  readonly label: string
  readonly onOpen: () => void
}

/**
 * A handle docked to the right window edge.
 *
 * The bottom toolbar already carries an assistant toggle, but once the side
 * panel collapses the user's attention is at the right edge while that toggle
 * sits at the bottom centre, so the panel reads as unrecoverable. This keeps a
 * reopen affordance where the panel actually went.
 */
export function CanvasAgentReopenHandle({
  visible,
  label,
  onOpen,
}: CanvasAgentReopenHandleProps) {
  if (!visible) return null

  const accessibleName = `展开${label}`

  return (
    <button
      type="button"
      className="canvas-agent-reopen-handle"
      aria-label={accessibleName}
      title={accessibleName}
      onClick={onOpen}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <HugeiconsIcon
        icon={SidebarLeft01Icon}
        size={18}
        strokeWidth={1.7}
        aria-hidden="true"
      />
      <span className="canvas-agent-reopen-handle__text" aria-hidden="true">
        {label}
      </span>
    </button>
  )
}
