"use client"

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import type { IconSvgElement } from "@hugeicons/react"
import {
  AiVideoIcon,
  ArrowRight01Icon,
  AudioWave01Icon,
  FilmRoll01Icon,
  ImageAdd01Icon,
  Layers01Icon,
  Legal01Icon,
  Link01Icon,
  ParagraphIcon,
  ScissorIcon,
} from "@hugeicons/core-free-icons"

import type { CanvasDataNodeKind } from "@/lib/canvas/data-graph"
import {
  CONNECTOR_MENU_TITLE,
  buildConnectorMenuItems,
  clampConnectorMenuPosition,
  type ConnectorMenuItem,
  type ConnectorMenuItemId,
  type ConnectorMenuSubItemId,
} from "@/lib/canvas/connector-menu"

const MENU_MARGIN = 8
const MENU_GAP = 4
const ESTIMATED_MENU_WIDTH = 200
const ESTIMATED_MENU_HEIGHT = 372

const ITEM_ICONS: Readonly<Record<ConnectorMenuItemId, IconSvgElement>> = {
  text: ParagraphIcon,
  image: ImageAdd01Icon,
  video: AiVideoIcon,
  "video-edit": ScissorIcon,
  director: Layers01Icon,
  "frame-read": FilmRoll01Icon,
  audio: AudioWave01Icon,
  script: Legal01Icon,
  reference: Link01Icon,
}

export type CanvasConnectorMenuProps = {
  /** Viewport coordinates of the point where the connector drag was released. */
  readonly x: number
  readonly y: number
  readonly sourceKind: CanvasDataNodeKind
  readonly menuRef?: RefObject<HTMLDivElement | null>
  readonly onSelect: (id: ConnectorMenuItemId, subItemId?: ConnectorMenuSubItemId) => void
  readonly onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void
}

type TitleInput = {
  readonly label: string
  readonly description: string
  readonly available: boolean
  readonly badge?: string
}

function titleFor(item: TitleInput) {
  return item.available
    ? `${item.label} · ${item.description}`
    : `${item.label} · ${item.badge ?? item.description}`
}

export function CanvasConnectorMenu({
  x,
  y,
  sourceKind,
  menuRef,
  onSelect,
  onKeyDown,
}: CanvasConnectorMenuProps) {
  const localRef = useRef<HTMLDivElement | null>(null)
  const rootRef = menuRef ?? localRef
  const items = buildConnectorMenuItems(sourceKind)
  const [openSubmenuId, setOpenSubmenuId] = useState<ConnectorMenuItemId | null>(null)
  const [position, setPosition] = useState(() =>
    clampConnectorMenuPosition({
      x,
      y,
      menuWidth: ESTIMATED_MENU_WIDTH,
      menuHeight: ESTIMATED_MENU_HEIGHT,
      viewportWidth: typeof window === "undefined" ? ESTIMATED_MENU_WIDTH * 4 : window.innerWidth,
      viewportHeight: typeof window === "undefined" ? ESTIMATED_MENU_HEIGHT * 2 : window.innerHeight,
      margin: MENU_MARGIN,
      gap: MENU_GAP,
    })
  )

  useLayoutEffect(() => {
    const rect = rootRef.current?.getBoundingClientRect()
    setPosition(
      clampConnectorMenuPosition({
        x,
        y,
        menuWidth: rect?.width || ESTIMATED_MENU_WIDTH,
        menuHeight: rect?.height || ESTIMATED_MENU_HEIGHT,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        margin: MENU_MARGIN,
        gap: MENU_GAP,
      })
    )
  }, [rootRef, x, y])

  const choose = (item: ConnectorMenuItem) => {
    if (!item.available) return
    if (item.submenu) {
      // Opening, not toggling: hovering the row already opened the submenu, so a
      // toggle would close it on the click that was meant to commit to it.
      setOpenSubmenuId(item.id)
      return
    }
    onSelect(item.id)
  }

  return (
    <div
      ref={rootRef}
      role="menu"
      aria-label="引用节点生成菜单"
      className="node-connector-menu"
      data-side={position.side}
      style={{ left: position.x, top: position.y }}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <p className="node-connector-menu__label">{CONNECTOR_MENU_TITLE}</p>
      {items.map((item) => {
        const submenuOpen = openSubmenuId === item.id

        return (
          <div
            className="node-connector-menu__slot"
            key={item.id}
            onPointerEnter={() => setOpenSubmenuId(item.submenu && item.available ? item.id : null)}
          >
            <button
              type="button"
              role="menuitem"
              data-menu-item={item.id}
              className={`node-connector-menu__item${item.available ? "" : " is-disabled"}${
                submenuOpen ? " is-open" : ""
              }`}
              aria-disabled={item.available ? undefined : "true"}
              aria-haspopup={item.submenu ? "menu" : undefined}
              aria-expanded={item.submenu ? submenuOpen : undefined}
              tabIndex={item.available ? 0 : -1}
              title={titleFor(item)}
              onClick={() => choose(item)}
            >
              <HugeiconsIcon icon={ITEM_ICONS[item.id]} size={17} strokeWidth={1.7} aria-hidden="true" />
              <span className="node-connector-menu__item-label">{item.label}</span>
              {item.badge ? (
                <span className="node-connector-menu__badge" data-stage={item.badge}>
                  {item.badge}
                </span>
              ) : null}
              {item.submenu ? (
                <HugeiconsIcon
                  className="node-connector-menu__chevron"
                  icon={ArrowRight01Icon}
                  size={15}
                  strokeWidth={1.7}
                  aria-hidden="true"
                />
              ) : null}
            </button>
            {item.submenu && submenuOpen ? (
              <div
                className="node-connector-menu__submenu"
                role="menu"
                aria-label={`${item.label}类型`}
              >
                {item.submenu.map((subItem) => (
                  <button
                    key={subItem.id}
                    type="button"
                    role="menuitem"
                    className={`node-connector-menu__item${subItem.available ? "" : " is-disabled"}`}
                    aria-disabled={subItem.available ? undefined : "true"}
                    tabIndex={subItem.available ? 0 : -1}
                    title={titleFor(subItem)}
                    onClick={() => {
                      if (!subItem.available) return
                      onSelect(item.id, subItem.id)
                    }}
                  >
                    <span className="node-connector-menu__item-label">{subItem.label}</span>
                    {subItem.badge ? (
                      <span className="node-connector-menu__badge" data-stage={subItem.badge}>
                        {subItem.badge}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
