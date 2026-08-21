import { describe, expect, it } from "vitest"
import {
  convertNativeTextShapeToAiTextNode,
  DEFAULT_TEXT_NODE_HEIGHT,
  DEFAULT_TEXT_NODE_MODEL,
  DEFAULT_TEXT_NODE_WIDTH,
} from "./text-node-migration"

describe("convertNativeTextShapeToAiTextNode", () => {
  it("converts native rich text while retaining position and content", () => {
    const result = convertNativeTextShapeToAiTextNode(
      {
        id: "shape:source",
        type: "text",
        x: 120,
        y: 80,
        props: {
          richText: {
            type: "doc",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "第一行" }] },
              { type: "paragraph", content: [{ type: "text", text: "第二行" }] },
            ],
          },
        },
      },
      { migratedAt: "2026-08-17T01:00:00.000Z" }
    )

    expect(result).toEqual({
      ok: true,
      text: "第一行\n第二行",
      shape: {
        type: "frame",
        x: 120,
        y: 80,
        props: { w: DEFAULT_TEXT_NODE_WIDTH, h: DEFAULT_TEXT_NODE_HEIGHT, name: "AI 文本" },
        meta: {
          kind: "text-node",
          asuiNode: "text-node",
          asuiMetaVersion: 1,
          modelId: DEFAULT_TEXT_NODE_MODEL,
          prompt: "",
          content: "第一行\n第二行",
          updatedAt: "2026-08-17T01:00:00.000Z",
          migratedFromShapeId: "shape:source",
        },
      },
    })
  })

  it("uses a supplied model and supports legacy plain text props", () => {
    const result = convertNativeTextShapeToAiTextNode(
      { type: "text", props: { text: "保留原文" } },
      { defaultModel: "  local-text  ", width: 500, height: 300 },
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.shape.meta.content).toBe("保留原文")
      expect(result.shape.meta.modelId).toBe("local-text")
      expect(result.shape.props).toEqual({ w: 500, h: 300, name: "AI 文本" })
    }
  })

  it("returns explicit results for non-text and empty text", () => {
    expect(convertNativeTextShapeToAiTextNode({ type: "geo", props: {} })).toMatchObject({
      ok: false,
      reason: "not-text",
    })
    expect(convertNativeTextShapeToAiTextNode({ type: "text", props: { richText: { type: "doc", content: [] } } })).toMatchObject({
      ok: false,
      reason: "empty-text",
    })
  })
})
