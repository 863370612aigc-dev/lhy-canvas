import { describe, expect, it } from "vitest"

import {
  MEDIA_NODE_ACTION_COMING_SOON,
  buildMediaNodeActions,
  placeMediaNodeActionBar,
} from "./media-node-actions"

describe("media node action bar contract", () => {
  it("wires download now and badges everything still being built", () => {
    for (const kind of ["image", "video"] as const) {
      const actions = buildMediaNodeActions(kind)
      const download = actions.find((action) => action.id === "download")

      expect(download?.available).toBe(true)
      expect(download?.badge).toBeUndefined()

      for (const action of actions) {
        if (action.id === "download") continue
        expect(action.available).toBe(false)
        expect(action.badge).toBe(MEDIA_NODE_ACTION_COMING_SOON)
      }
    }
  })

  it("names the download for the medium it will save", () => {
    const label = (kind: "image" | "video") =>
      buildMediaNodeActions(kind).find((action) => action.id === "download")?.label

    expect(label("image")).toBe("下载原图")
    expect(label("video")).toBe("下载原视频")
  })

  it("offers each medium the actions that apply to it", () => {
    const ids = (kind: "image" | "video") => buildMediaNodeActions(kind).map((action) => action.id)

    expect(ids("image")).toContain("grid")
    expect(ids("image")).not.toContain("extend")
    expect(ids("video")).toContain("extend")
    expect(ids("video")).toContain("extract-frame")
    expect(ids("video")).not.toContain("grid")
  })

  it("keeps output actions last so the separator has a stable meaning", () => {
    for (const kind of ["image", "video"] as const) {
      const groups = buildMediaNodeActions(kind).map((action) => action.group)
      expect(groups.indexOf("output")).toBeGreaterThan(groups.lastIndexOf("derive"))
    }
  })
})

describe("media node action bar placement", () => {
  const base = {
    barWidth: 300,
    barHeight: 40,
    viewportWidth: 1280,
    viewportHeight: 800,
    gap: 12,
    margin: 8,
  }

  it("sits above the node and centres on it", () => {
    const position = placeMediaNodeActionBar({
      ...base,
      nodeBounds: { x: 400, y: 300, w: 500, h: 280 },
    })

    expect(position.placement).toBe("above")
    expect(position.y).toBe(300 - 12 - 40)
    expect(position.x).toBe(400 + 250 - 150)
  })

  it("flips below when the node is against the top edge", () => {
    const position = placeMediaNodeActionBar({
      ...base,
      nodeBounds: { x: 400, y: 20, w: 500, h: 280 },
    })

    expect(position.placement).toBe("below")
    expect(position.y).toBe(20 + 280 + 12)
  })

  it("keeps the bar on screen for a node running off either side", () => {
    const offLeft = placeMediaNodeActionBar({
      ...base,
      nodeBounds: { x: -400, y: 300, w: 200, h: 200 },
    })
    expect(offLeft.x).toBe(8)

    const offRight = placeMediaNodeActionBar({
      ...base,
      nodeBounds: { x: 1240, y: 300, w: 200, h: 200 },
    })
    expect(offRight.x).toBe(1280 - 300 - 8)
  })

  it("keeps a flipped bar reachable when the node is taller than the viewport", () => {
    const position = placeMediaNodeActionBar({
      ...base,
      nodeBounds: { x: 400, y: 0, w: 500, h: 4000 },
    })

    expect(position.placement).toBe("below")
    expect(position.y).toBe(800 - 40 - 8)
  })
})
