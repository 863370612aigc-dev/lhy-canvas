import { describe, expect, it } from "vitest"

import {
  canvasNodeChildAcceptance,
  findNestedCanvasNodeFrameIds,
} from "./node-containment"

describe("canvas node containment", () => {
  it("keeps ordinary nodes independent while preserving media children", () => {
    expect(canvasNodeChildAcceptance({ kind: "text-node" }, "image")).toBe(false)
    expect(canvasNodeChildAcceptance({ kind: "script-node" }, "text")).toBe(false)
    expect(canvasNodeChildAcceptance({ kind: "image-holder" }, "image")).toBe(true)
    expect(canvasNodeChildAcceptance({ kind: "video-node" }, "video")).toBe(true)
    expect(canvasNodeChildAcceptance({ kind: "image-holder" }, "frame")).toBe(false)
    expect(canvasNodeChildAcceptance({}, "frame")).toBeNull()
  })

  it("finds only business frames nested under another business frame", () => {
    expect(findNestedCanvasNodeFrameIds([
      {
        id: "shape:parent",
        type: "frame",
        parentId: "page:page",
        meta: { kind: "image-holder" },
      },
      {
        id: "shape:nested-text",
        type: "frame",
        parentId: "shape:parent",
        meta: { kind: "text-node" },
      },
      {
        id: "shape:media-child",
        type: "image",
        parentId: "shape:parent",
        meta: { kind: "generated-image" },
      },
      {
        id: "shape:ordinary-frame",
        type: "frame",
        parentId: "shape:parent",
        meta: {},
      },
    ])).toEqual(["shape:nested-text"])
  })
})
