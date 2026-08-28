import { describe, expect, it } from "vitest"

import {
  CONNECTOR_MENU_COMING_SOON,
  buildConnectorMenuItems,
  clampConnectorMenuPosition,
  connectorMenuTargetKind,
} from "./connector-menu"

describe("connector menu contract", () => {
  it("keeps one item order whatever the source is", () => {
    const order = (kind: Parameters<typeof buildConnectorMenuItems>[0]) =>
      buildConnectorMenuItems(kind).map((item) => item.id)

    expect(order("text")).toEqual(order("video"))
    expect(order("text")).toEqual([
      "text",
      "image",
      "video",
      "video-edit",
      "director",
      "frame-read",
      "audio",
      "script",
      "reference",
    ])
  })

  it("creates the four node kinds the canvas can build and badges the rest", () => {
    const items = buildConnectorMenuItems("text")
    const available = items.filter((item) => item.available).map((item) => item.id)

    expect(available).toEqual(["text", "image", "video", "script"])
    for (const item of items) {
      if (item.available) continue
      expect(item.badge).toBeTruthy()
    }
  })

  it("labels a planned capability by its stage instead of the generic badge", () => {
    const byId = new Map(buildConnectorMenuItems("video").map((item) => [item.id, item]))

    expect(byId.get("video-edit")?.badge).toBe("Beta")
    expect(byId.get("director")?.badge).toBe("NEW")
    expect(byId.get("frame-read")?.badge).toBe("SD 2.5")
    expect(byId.get("audio")?.badge).toBe(CONNECTOR_MENU_COMING_SOON)
  })

  it("offers a script kind picker rather than one unexplained script node", () => {
    const script = buildConnectorMenuItems("text").find((item) => item.id === "script")

    expect(script?.submenu?.map((sub) => sub.id)).toEqual([
      "storyboard",
      "voiceover",
      "advertising",
    ])
    expect(script?.submenu?.filter((sub) => sub.available)).toHaveLength(1)
  })

  it("maps only the wired items onto a node kind", () => {
    expect(connectorMenuTargetKind("image")).toBe("image")
    expect(connectorMenuTargetKind("script")).toBe("script")
    expect(connectorMenuTargetKind("director")).toBeNull()
    expect(connectorMenuTargetKind("reference")).toBeNull()
  })
})

describe("connector menu placement", () => {
  const base = {
    menuWidth: 200,
    menuHeight: 300,
    viewportWidth: 1000,
    viewportHeight: 800,
    margin: 8,
    gap: 4,
  }

  it("opens to the right of the drop point when there is room", () => {
    const position = clampConnectorMenuPosition({ ...base, x: 400, y: 400 })

    expect(position.side).toBe("right")
    expect(position.x).toBe(404)
    expect(position.y).toBe(400)
  })

  it("flips to the left rather than running off the right edge", () => {
    const position = clampConnectorMenuPosition({ ...base, x: 960, y: 400 })

    expect(position.side).toBe("left")
    expect(position.x).toBe(756)
  })

  it("keeps a menu dropped near an edge fully on screen", () => {
    const high = clampConnectorMenuPosition({ ...base, x: 400, y: 10 })
    const low = clampConnectorMenuPosition({ ...base, x: 400, y: 790 })

    // The menu is centred on y, so its own half-height is the usable margin.
    expect(high.y).toBe(158)
    expect(low.y).toBe(642)
  })
})
