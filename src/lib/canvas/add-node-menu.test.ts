import { describe, expect, it } from "vitest"

import {
  ADD_NODE_MENU_COMING_SOON,
  buildAddNodeMenuGroups,
  clampAddNodeMenuPosition,
  shouldOpenAddNodeMenu,
  type AddNodeMenuItemId,
} from "./add-node-menu"

function allItems() {
  return buildAddNodeMenuGroups().flatMap((group) => group.items)
}

describe("add node menu groups", () => {
  it("keeps the LibTV-style two group structure", () => {
    const groups = buildAddNodeMenuGroups()
    expect(groups.map((group) => group.id)).toEqual(["nodes", "resources"])
    expect(groups[0].label).toBe("添加节点")
    expect(groups[1].label).toBe("添加资源")
  })

  it("lists every planned node kind so the menu shape never changes again", () => {
    const groups = buildAddNodeMenuGroups()
    expect(groups[0].items.map((item) => item.id)).toEqual([
      "text",
      "image",
      "video",
      "audio",
      "script",
      "material",
    ])
    expect(groups[1].items.map((item) => item.id)).toEqual(["upload", "history"])
  })

  it("marks only what the app can actually do today as available", () => {
    const available = allItems()
      .filter((item) => item.available)
      .map((item) => item.id)
    expect(available).toEqual<AddNodeMenuItemId[]>(["text", "image", "video", "script", "upload"])
  })

  it("badges every unavailable item and never badges an available one", () => {
    for (const item of allItems()) {
      if (item.available) {
        expect(item.badge, item.id).toBeUndefined()
      } else {
        expect(item.badge, item.id).toBe(ADD_NODE_MENU_COMING_SOON)
      }
    }
  })

  it("gives every item a non-empty Chinese label", () => {
    for (const item of allItems()) {
      expect(item.label.trim().length, item.id).toBeGreaterThan(0)
    }
  })
})

describe("shouldOpenAddNodeMenu", () => {
  const base = { toolId: "select", hasShapeAtPoint: false, isEditing: false }

  it("opens on empty canvas with the select or hand tool", () => {
    expect(shouldOpenAddNodeMenu(base)).toBe(true)
    expect(shouldOpenAddNodeMenu({ ...base, toolId: "hand" })).toBe(true)
  })

  it("never hijacks a double click that lands on a shape", () => {
    expect(shouldOpenAddNodeMenu({ ...base, hasShapeAtPoint: true })).toBe(false)
  })

  it("never hijacks while a shape is being edited", () => {
    expect(shouldOpenAddNodeMenu({ ...base, isEditing: true })).toBe(false)
  })

  it("leaves drawing and annotation tools alone", () => {
    for (const toolId of ["draw", "text", "arrow", "geo", "highlight", "eraser", "laser"]) {
      expect(shouldOpenAddNodeMenu({ ...base, toolId }), toolId).toBe(false)
    }
  })
})

describe("clampAddNodeMenuPosition", () => {
  const viewport = { viewportWidth: 1000, viewportHeight: 800, margin: 8 }
  const size = { menuWidth: 200, menuHeight: 400 }

  it("keeps the menu at the pointer when it fits", () => {
    expect(clampAddNodeMenuPosition({ x: 100, y: 100, ...size, ...viewport })).toEqual({
      x: 100,
      y: 100,
    })
  })

  it("flips back inside the viewport near the right and bottom edges", () => {
    expect(clampAddNodeMenuPosition({ x: 950, y: 700, ...size, ...viewport })).toEqual({
      x: 792,
      y: 392,
    })
  })

  it("never returns a negative origin when the menu is taller than the viewport", () => {
    const result = clampAddNodeMenuPosition({
      x: 10,
      y: 10,
      menuWidth: 200,
      menuHeight: 2000,
      ...viewport,
    })
    expect(result.x).toBeGreaterThanOrEqual(8)
    expect(result.y).toBeGreaterThanOrEqual(8)
  })
})
