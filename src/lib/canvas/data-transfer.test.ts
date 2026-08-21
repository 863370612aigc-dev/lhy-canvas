import { describe, expect, it } from "vitest"

import { resolveCanvasMediaTransfer, resolveCanvasPromptTransfer } from "./data-transfer"

describe("canvas data transfer", () => {
  it("passes current upstream text into the real generation prompt before local text", () => {
    const transfer = resolveCanvasPromptTransfer("本地补充", [
      {
        sourceNodeId: "text-a",
        state: "fresh",
        value: "真实的上游提示词",
      },
    ])

    expect(transfer).toEqual({
      prompt: "真实的上游提示词\n\n本地补充",
      state: "fresh",
      sourceNodeIds: ["text-a"],
    })
  })

  it("uses the latest stale value for rerun while preserving the stale state", () => {
    const transfer = resolveCanvasPromptTransfer("", [
      {
        sourceNodeId: "text-a",
        state: "stale",
        value: "上游刚刚修改后的内容",
      },
    ])

    expect(transfer).toEqual({
      prompt: "上游刚刚修改后的内容",
      state: "stale",
      sourceNodeIds: ["text-a"],
    })
  })

  it("does not invent a payload for a missing source", () => {
    const transfer = resolveCanvasPromptTransfer("本地补充", [
      {
        sourceNodeId: "deleted-text",
        state: "missing",
      },
    ])

    expect(transfer).toEqual({
      prompt: "本地补充",
      state: "missing",
      sourceNodeIds: ["deleted-text"],
    })
  })
})

describe("canvas media transfer", () => {
  it("passes a current upstream image through as a fresh reference", () => {
    const transfer = resolveCanvasMediaTransfer([
      {
        sourceNodeId: "image-a",
        state: "fresh",
        mediaType: "image",
        src: "asset:upstream-image",
      },
    ])

    expect(transfer).toEqual({
      references: [
        {
          sourceNodeId: "image-a",
          mediaType: "image",
          src: "asset:upstream-image",
          name: "上游图片 1",
          state: "fresh",
        },
      ],
      state: "fresh",
      sourceNodeIds: ["image-a"],
      missingSourceNodeIds: [],
      pendingSourceNodeIds: [],
    })
  })

  it("keeps the latest stale media available for rerun while reporting stale", () => {
    const transfer = resolveCanvasMediaTransfer([
      {
        sourceNodeId: "video-a",
        state: "stale",
        mediaType: "video",
        src: "asset:regenerated-video",
      },
    ])

    expect(transfer.references).toEqual([
      {
        sourceNodeId: "video-a",
        mediaType: "video",
        src: "asset:regenerated-video",
        name: "上游视频 1",
        state: "stale",
      },
    ])
    expect(transfer.state).toBe("stale")
  })

  it("reports a deleted upstream node as missing instead of silently dropping it", () => {
    const transfer = resolveCanvasMediaTransfer([
      {
        sourceNodeId: "image-a",
        state: "fresh",
        mediaType: "image",
        src: "asset:kept-image",
      },
      {
        sourceNodeId: "deleted-image",
        state: "missing",
        mediaType: "image",
      },
    ])

    expect(transfer.references).toHaveLength(1)
    expect(transfer.references[0]?.sourceNodeId).toBe("image-a")
    expect(transfer.state).toBe("missing")
    expect(transfer.missingSourceNodeIds).toEqual(["deleted-image"])
    expect(transfer.pendingSourceNodeIds).toEqual([])
    expect(transfer.sourceNodeIds).toEqual(["image-a", "deleted-image"])
  })

  it("reports a connected source that has not generated yet as pending, not missing", () => {
    const transfer = resolveCanvasMediaTransfer([
      {
        sourceNodeId: "image-a",
        state: "fresh",
        mediaType: "image",
      },
    ])

    expect(transfer.references).toEqual([])
    expect(transfer.pendingSourceNodeIds).toEqual(["image-a"])
    expect(transfer.missingSourceNodeIds).toEqual([])
    // A node that simply has not generated yet must not block generation the
    // way a deleted upstream node does.
    expect(transfer.state).toBe("fresh")
  })

  it("keeps a deleted upstream node separate from one that is merely pending", () => {
    const transfer = resolveCanvasMediaTransfer([
      {
        sourceNodeId: "not-generated-yet",
        state: "fresh",
        mediaType: "image",
      },
      {
        sourceNodeId: "deleted-image",
        state: "missing",
        mediaType: "image",
      },
    ])

    expect(transfer.pendingSourceNodeIds).toEqual(["not-generated-yet"])
    expect(transfer.missingSourceNodeIds).toEqual(["deleted-image"])
    expect(transfer.state).toBe("missing")
  })

  it("keeps a stale source pending without downgrading it to fresh", () => {
    const transfer = resolveCanvasMediaTransfer([
      {
        sourceNodeId: "image-a",
        state: "stale",
        mediaType: "image",
      },
    ])

    expect(transfer.references).toEqual([])
    expect(transfer.pendingSourceNodeIds).toEqual(["image-a"])
    expect(transfer.state).toBe("stale")
  })

  it("numbers each media kind independently and drops duplicate sources", () => {
    const transfer = resolveCanvasMediaTransfer([
      {
        sourceNodeId: "image-a",
        state: "fresh",
        mediaType: "image",
        src: "asset:image-a",
      },
      {
        sourceNodeId: "image-a",
        state: "fresh",
        mediaType: "image",
        src: "asset:image-a",
      },
      {
        sourceNodeId: "image-b",
        state: "fresh",
        mediaType: "image",
        src: "asset:image-b",
      },
      {
        sourceNodeId: "video-a",
        state: "fresh",
        mediaType: "video",
        src: "asset:video-a",
      },
    ])

    expect(transfer.references.map((reference) => reference.name)).toEqual([
      "上游图片 1",
      "上游图片 2",
      "上游视频 1",
    ])
    expect(transfer.state).toBe("fresh")
  })
})
