"use client"

import { HugeiconsIcon } from "@hugeicons/react"
import type { IconSvgElement } from "@hugeicons/react"
import {
  Camera01Icon,
  Clock01Icon,
  Download04Icon,
  Film01Icon,
  Grid02Icon,
  HdIcon,
  Maximize01Icon,
  Sun03Icon,
} from "@hugeicons/core-free-icons"

import {
  buildMediaNodeActions,
  placeMediaNodeActionBar,
  type MediaNodeAction,
  type MediaNodeActionId,
  type MediaNodeKind,
} from "@/lib/canvas/media-node-actions"

/**
 * Sized to the widest bar we render so placement can run before layout. The
 * bar is centred and clamped, so a small error shifts it slightly rather than
 * pushing it off screen.
 */
const ESTIMATED_BAR_WIDTH = 396
const ESTIMATED_BAR_HEIGHT = 40
const BAR_GAP = 12
const BAR_MARGIN = 8

const ACTION_ICONS: Readonly<Record<MediaNodeActionId, IconSvgElement>> = {
  upscale: HdIcon,
  angles: Camera01Icon,
  relight: Sun03Icon,
  grid: Grid02Icon,
  extend: Clock01Icon,
  "extract-frame": Film01Icon,
  download: Download04Icon,
  expand: Maximize01Icon,
}

export type CanvasMediaNodeActionsProps = {
  readonly kind: MediaNodeKind
  readonly nodeBounds: Readonly<{ x: number; y: number; w: number; h: number }>
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly onAction: (id: MediaNodeActionId) => void
}

function titleFor(action: MediaNodeAction) {
  return action.badge ? `${action.label} · ${action.badge}` : `${action.label} · ${action.description}`
}

export function CanvasMediaNodeActions({
  kind,
  nodeBounds,
  viewportWidth,
  viewportHeight,
  onAction,
}: CanvasMediaNodeActionsProps) {
  const actions = buildMediaNodeActions(kind)
  const position = placeMediaNodeActionBar({
    nodeBounds,
    barWidth: ESTIMATED_BAR_WIDTH,
    barHeight: ESTIMATED_BAR_HEIGHT,
    viewportWidth,
    viewportHeight,
    gap: BAR_GAP,
    margin: BAR_MARGIN,
  })

  return (
    <div
      className="canvas-media-node-actions"
      data-placement={position.placement}
      style={{ left: position.x, top: position.y }}
      role="toolbar"
      aria-label={`${kind === "video" ? "视频" : "图片"}节点操作`}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {actions.map((action, index) => {
        const previous = actions[index - 1]
        const startsOutputGroup = previous !== undefined && previous.group !== action.group

        return (
          <div className="canvas-media-node-actions__slot" key={action.id}>
            {startsOutputGroup ? (
              <span className="canvas-media-node-actions__separator" aria-hidden="true" />
            ) : null}
            <button
              type="button"
              className="canvas-media-node-actions__button"
              disabled={!action.available}
              aria-label={titleFor(action)}
              title={titleFor(action)}
              data-action={action.id}
              onClick={() => onAction(action.id)}
            >
              <HugeiconsIcon icon={ACTION_ICONS[action.id]} size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>{action.label}</span>
              {action.badge ? (
                <span className="canvas-media-node-actions__badge">{action.badge}</span>
              ) : null}
            </button>
          </div>
        )
      })}
    </div>
  )
}
