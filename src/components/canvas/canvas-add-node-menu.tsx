"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  AiVideoIcon,
  DocumentAttachmentIcon,
  Image01Icon,
  ImageAdd01Icon,
  Legal01Icon,
  MusicNote01Icon,
  Time04Icon,
  Upload01Icon,
} from "@hugeicons/core-free-icons"

import {
  clampAddNodeMenuPosition,
  type AddNodeMenuGroup,
  type AddNodeMenuItemId,
} from "@/lib/canvas/add-node-menu"

const MENU_MARGIN = 8
const ESTIMATED_MENU_WIDTH = 232
const ESTIMATED_MENU_HEIGHT = 440

const ITEM_ICONS: Record<AddNodeMenuItemId, typeof Image01Icon> = {
  text: DocumentAttachmentIcon,
  image: ImageAdd01Icon,
  video: AiVideoIcon,
  audio: MusicNote01Icon,
  script: Legal01Icon,
  material: Image01Icon,
  upload: Upload01Icon,
  history: Time04Icon,
}

type CanvasAddNodeMenuProps = {
  readonly open: boolean
  /** Viewport coordinates of the double click. */
  readonly x: number
  readonly y: number
  readonly groups: readonly AddNodeMenuGroup[]
  readonly onSelect: (id: AddNodeMenuItemId) => void
  readonly onClose: () => void
}

export function CanvasAddNodeMenu({
  open,
  x,
  y,
  groups,
  onSelect,
  onClose,
}: CanvasAddNodeMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState({ x, y })

  const availableIds = groups.flatMap((group) =>
    group.items.filter((item) => item.available).map((item) => item.id)
  )

  const focusItem = useCallback((id: AddNodeMenuItemId) => {
    const node = menuRef.current?.querySelector<HTMLButtonElement>(
      `[data-menu-item="${id}"]`
    )
    node?.focus()
  }, [])

  const measure = useCallback(() => {
    const rect = menuRef.current?.getBoundingClientRect()
    setPosition(
      clampAddNodeMenuPosition({
        x,
        y,
        menuWidth: rect?.width || ESTIMATED_MENU_WIDTH,
        menuHeight: rect?.height || ESTIMATED_MENU_HEIGHT,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        margin: MENU_MARGIN,
      })
    )
  }, [x, y])

  useLayoutEffect(() => {
    if (!open) return
    measure()
  }, [measure, open])

  useEffect(() => {
    if (!open) return
    const first = availableIds[0]
    if (first) focusItem(first)
    // Focus only needs to land once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    const onWindowChange = () => onClose()
    // Escape is bound at the document because the canvas may still own focus
    // when the menu opens; a menu-scoped handler would never see the key.
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      onClose()
    }
    document.addEventListener("keydown", onDocumentKeyDown)
    window.addEventListener("resize", onWindowChange)
    window.addEventListener("wheel", onWindowChange, { passive: true })
    return () => {
      document.removeEventListener("keydown", onDocumentKeyDown)
      window.removeEventListener("resize", onWindowChange)
      window.removeEventListener("wheel", onWindowChange)
    }
  }, [onClose, open])

  if (!open) return null

  const moveFocus = (delta: number) => {
    if (availableIds.length === 0) return
    const active = menuRef.current?.querySelector<HTMLButtonElement>("[data-menu-item]:focus")
    const activeId = active?.dataset.menuItem as AddNodeMenuItemId | undefined
    const currentIndex = activeId ? availableIds.indexOf(activeId) : -1
    const nextIndex =
      (currentIndex + delta + availableIds.length) % availableIds.length
    focusItem(availableIds[nextIndex])
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // Escape is handled by the document listener above so that it works even
    // when focus is outside the menu.
    if (event.key === "ArrowDown") {
      event.preventDefault()
      moveFocus(1)
      return
    }
    if (event.key === "ArrowUp") {
      event.preventDefault()
      moveFocus(-1)
    }
  }

  const choose = (id: AddNodeMenuItemId, available: boolean) => {
    if (!available) return
    onSelect(id)
    onClose()
  }

  return (
    <>
      <div
        className="canvas-add-node-menu__backdrop"
        data-testid="canvas-add-node-menu-backdrop"
        onPointerDown={(event) => {
          event.stopPropagation()
          onClose()
        }}
        onClick={(event) => event.stopPropagation()}
      />
      <div
        ref={menuRef}
        role="menu"
        aria-label="添加节点菜单"
        className="canvas-add-node-menu"
        style={{ left: `${position.x}px`, top: `${position.y}px` }}
        onKeyDown={handleKeyDown}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      >
        {groups.map((group) => (
          <div key={group.id} className="canvas-add-node-menu__group">
            <p className="canvas-add-node-menu__group-label">{group.label}</p>
            {group.items.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                data-menu-item={item.id}
                className={`canvas-add-node-menu__item${
                  item.available ? "" : " is-disabled"
                }`}
                aria-disabled={item.available ? undefined : "true"}
                tabIndex={item.available ? 0 : -1}
                title={item.description}
                onClick={() => choose(item.id, item.available)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault()
                    choose(item.id, item.available)
                  }
                }}
              >
                <HugeiconsIcon
                  icon={ITEM_ICONS[item.id]}
                  size={17}
                  strokeWidth={1.7}
                  aria-hidden="true"
                />
                <span className="canvas-add-node-menu__item-label">{item.label}</span>
                {item.badge ? (
                  <span className="canvas-add-node-menu__badge">{item.badge}</span>
                ) : null}
              </button>
            ))}
          </div>
        ))}
      </div>
    </>
  )
}
