import { describe, expect, it } from "vitest"

import {
  CanvasDataGraphError,
  connectCanvasDataNodes,
  markCanvasDownstreamStale,
  parseCanvasDataInputs,
  refreshCanvasDataNode,
  reconcileCanvasDataGraphState,
  resolveCanvasDataReferences,
  type CanvasDataGraphNode,
} from "./data-graph"

function node(
  id: string,
  kind: CanvasDataGraphNode["kind"],
  options: Partial<CanvasDataGraphNode> = {}
): CanvasDataGraphNode {
  return {
    id,
    kind,
    revision: `${id}-r1`,
    inputEdges: [],
    dataState: "fresh",
    ...options,
  }
}

describe("canvas data graph", () => {
  it("connects more than one image source to a video reference input", () => {
    const first = connectCanvasDataNodes({
      nodes: [node("image-a", "image"), node("image-b", "image"), node("video", "video")],
      sourceNodeId: "image-a",
      targetNodeId: "video",
      edgeId: "edge-a",
      now: "2026-08-14T00:00:00.000Z",
    })
    const second = connectCanvasDataNodes({
      nodes: first.nodes,
      sourceNodeId: "image-b",
      targetNodeId: "video",
      edgeId: "edge-b",
      now: "2026-08-14T00:00:01.000Z",
    })

    const video = second.nodes.find((candidate) => candidate.id === "video")
    expect(video?.inputEdges).toMatchObject([
      { id: "edge-a", dataType: "image", targetPortId: "references" },
      { id: "edge-b", dataType: "image", targetPortId: "references" },
    ])
  })

  it("connects an image source to a text node for reverse prompting", () => {
    const result = connectCanvasDataNodes({
      nodes: [node("image", "image"), node("text", "text")],
      sourceNodeId: "image",
      targetNodeId: "text",
      edgeId: "image-to-prompt",
    })

    expect(result.edge).toMatchObject({
      dataType: "image",
      targetPortId: "context",
    })
  })

  it("rejects a connection that would introduce a cycle", () => {
    const first = connectCanvasDataNodes({
      nodes: [node("video-a", "video"), node("video-b", "video")],
      sourceNodeId: "video-a",
      targetNodeId: "video-b",
      edgeId: "edge-a",
    })

    expect(() =>
      connectCanvasDataNodes({
        nodes: first.nodes,
        sourceNodeId: "video-b",
        targetNodeId: "video-a",
        edgeId: "edge-b",
      })
    ).toThrowError(new CanvasDataGraphError("cycle", "这条连线会形成循环"))
  })

  it("marks every downstream node stale without marking the changed source", () => {
    const image = node("image", "image")
    const videoA = node("video-a", "video", {
      inputEdges: [
        {
          id: "edge-a",
          sourceNodeId: "image",
          sourcePortId: "result",
          targetPortId: "references",
          dataType: "image",
          sourceRevision: image.revision,
          createdAt: "2026-08-14T00:00:00.000Z",
        },
      ],
    })
    const videoB = node("video-b", "video", {
      inputEdges: [
        {
          id: "edge-b",
          sourceNodeId: "video-a",
          sourcePortId: "result",
          targetPortId: "references",
          dataType: "video",
          sourceRevision: videoA.revision,
          createdAt: "2026-08-14T00:00:01.000Z",
        },
      ],
    })

    const next = markCanvasDownstreamStale([image, videoA, videoB], ["image"], {
      now: "2026-08-14T00:00:02.000Z",
    })

    expect(next.find((candidate) => candidate.id === "image")?.dataState).toBe("fresh")
    expect(next.find((candidate) => candidate.id === "video-a")).toMatchObject({
      dataState: "stale",
      staleFromNodeIds: ["image"],
    })
    expect(next.find((candidate) => candidate.id === "video-b")).toMatchObject({
      dataState: "stale",
      staleFromNodeIds: ["image", "video-a"],
    })
  })

  it("marks a target missing when its connected source no longer exists", () => {
    const target = node("video", "video", {
      inputEdges: [
        {
          id: "edge-deleted",
          sourceNodeId: "deleted-image",
          sourcePortId: "result",
          targetPortId: "references",
          dataType: "image",
          sourceRevision: "deleted-r1",
          createdAt: "2026-08-14T00:00:00.000Z",
        },
      ],
    })

    const next = markCanvasDownstreamStale([target], ["deleted-image"], {
      now: "2026-08-14T00:00:01.000Z",
    })

    expect(next[0]).toMatchObject({
      dataState: "missing",
      staleFromNodeIds: ["deleted-image"],
      staleAt: "2026-08-14T00:00:01.000Z",
    })
  })

  it("reconciles persisted graph state against sources that actually exist", () => {
    const missingTarget = node("video", "video", {
      dataState: "fresh",
      inputEdges: [
        {
          id: "edge-restored",
          sourceNodeId: "missing-text",
          sourcePortId: "result",
          targetPortId: "prompt",
          dataType: "text",
          sourceRevision: "text-r1",
          createdAt: "2026-08-14T00:00:00.000Z",
        },
      ],
    })

    expect(reconcileCanvasDataGraphState([missingTarget])[0]).toMatchObject({
      dataState: "missing",
      staleFromNodeIds: ["missing-text"],
    })

    const restoredSource = node("missing-text", "text", { revision: "text-r2" })
    expect(reconcileCanvasDataGraphState([restoredSource, {
      ...missingTarget,
      dataState: "missing",
    }])[1]).toMatchObject({
      dataState: "stale",
      staleFromNodeIds: ["missing-text"],
    })
  })

  it("propagates reconciled stale state through a restored multi-step workflow", () => {
    const source = node("source", "text", { revision: "source-r2" })
    const middle = node("middle", "text", {
      inputEdges: [
        {
          id: "edge-source-middle",
          sourceNodeId: "source",
          sourcePortId: "result",
          targetPortId: "context",
          dataType: "text",
          sourceRevision: "source-r1",
          createdAt: "2026-08-14T00:00:00.000Z",
        },
      ],
    })
    const target = node("target", "video", {
      inputEdges: [
        {
          id: "edge-middle-target",
          sourceNodeId: "middle",
          sourcePortId: "result",
          targetPortId: "prompt",
          dataType: "text",
          sourceRevision: middle.revision,
          createdAt: "2026-08-14T00:00:01.000Z",
        },
      ],
    })

    const next = reconcileCanvasDataGraphState([source, middle, target])

    expect(next.find((candidate) => candidate.id === "middle")).toMatchObject({
      dataState: "stale",
      staleFromNodeIds: ["source"],
    })
    expect(next.find((candidate) => candidate.id === "target")).toMatchObject({
      dataState: "stale",
      staleFromNodeIds: ["middle", "source"],
    })
  })

  it("refreshes consumed revisions after a manual rerun", () => {
    const image = node("image", "image", { revision: "image-r2" })
    const video = node("video", "video", {
      dataState: "missing",
      staleFromNodeIds: ["image"],
      inputEdges: [
        {
          id: "edge",
          sourceNodeId: "image",
          sourcePortId: "result",
          targetPortId: "references",
          dataType: "image",
          sourceRevision: "image-r1",
          createdAt: "2026-08-14T00:00:00.000Z",
        },
      ],
    })

    const next = refreshCanvasDataNode([image, video], "video")
    expect(next.find((candidate) => candidate.id === "video")).toMatchObject({
      dataState: "fresh",
      staleFromNodeIds: [],
      inputEdges: [{ sourceRevision: "image-r2" }],
    })
  })

  it("resolves current, stale and missing references", () => {
    const image = node("image", "image", { revision: "image-r2" })
    const video = node("video", "video", {
      inputEdges: [
        {
          id: "current",
          sourceNodeId: "image",
          sourcePortId: "result",
          targetPortId: "references",
          dataType: "image",
          sourceRevision: "image-r2",
          createdAt: "2026-08-14T00:00:00.000Z",
        },
        {
          id: "missing",
          sourceNodeId: "deleted",
          sourcePortId: "result",
          targetPortId: "references",
          dataType: "image",
          sourceRevision: "deleted-r1",
          createdAt: "2026-08-14T00:00:01.000Z",
        },
      ],
    })

    expect(resolveCanvasDataReferences([image, video], "video")).toMatchObject([
      { edge: { id: "current" }, status: "current" },
      { edge: { id: "missing" }, status: "missing" },
    ])
  })

  it("filters malformed metadata and keeps valid legacy-safe edges", () => {
    expect(
      parseCanvasDataInputs({
        dataInputs: [
          null,
          { id: "bad", sourceNodeId: "image" },
          {
            id: "valid",
            sourceNodeId: "image",
            sourcePortId: "result",
            targetPortId: "references",
            dataType: "image",
            sourceRevision: "image-r1",
            createdAt: "2026-08-14T00:00:00.000Z",
          },
        ],
      })
    ).toEqual([
      {
        id: "valid",
        sourceNodeId: "image",
        sourcePortId: "result",
        targetPortId: "references",
        dataType: "image",
        sourceRevision: "image-r1",
        createdAt: "2026-08-14T00:00:00.000Z",
      },
    ])
  })
})
