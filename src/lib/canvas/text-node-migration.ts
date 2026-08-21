/**
 * Pure conversion of a native tldraw text shape into the frame/meta shape used
 * by the AI text node.  This module deliberately does not depend on Editor.
 */

export const DEFAULT_TEXT_NODE_WIDTH = 380
export const DEFAULT_TEXT_NODE_HEIGHT = 360
export const DEFAULT_TEXT_NODE_MODEL = "gpt-4.1-mini"

export type NativeTextShapeLike = {
  id?: string
  type?: unknown
  x?: unknown
  y?: unknown
  props?: unknown
}

export type AiTextNodeShapeDescription = {
  type: "frame"
  x: number
  y: number
  props: {
    w: number
    h: number
    name: "AI 文本"
  }
  meta: {
    kind: "text-node"
    asuiNode: "text-node"
    asuiMetaVersion: 1
    modelId: string
    prompt: string
    content: string
    updatedAt: string
    migratedFromShapeId?: string
  }
}

export type TextNodeMigrationResult =
  | { ok: true; shape: AiTextNodeShapeDescription; text: string }
  | { ok: false; reason: "not-text" | "empty-text"; message: string }

export type TextNodeMigrationOptions = {
  defaultModel?: string
  width?: number
  height?: number
  migratedAt?: string
}

function readRichText(value: unknown): string {
  if (!value || typeof value !== "object") return ""
  const node = value as { type?: unknown; text?: unknown; content?: unknown }
  if (node.type === "text") return typeof node.text === "string" ? node.text : ""
  if (!Array.isArray(node.content)) return ""

  const separator = node.type === "doc" || node.type === "blockquote" ? "\n" : ""
  return node.content.map((child) => readRichText(child)).join(separator)
}

function finiteOr(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function positiveOr(value: unknown, fallback: number) {
  const number = finiteOr(value, fallback)
  return number > 0 ? number : fallback
}

/** Convert a selected native tldraw text shape without mutating it. */
export function convertNativeTextShapeToAiTextNode(
  shape: NativeTextShapeLike | null | undefined,
  options: TextNodeMigrationOptions = {},
): TextNodeMigrationResult {
  if (!shape || shape.type !== "text") {
    return { ok: false, reason: "not-text", message: "选中的图形不是原生文本图形" }
  }

  const props = shape.props && typeof shape.props === "object"
    ? shape.props as { text?: unknown; richText?: unknown }
    : {}
  // tldraw 5 stores text as richText; text also supports old/exported shapes.
  const text = typeof props.text === "string" ? props.text : readRichText(props.richText)
  if (!text.trim()) {
    return { ok: false, reason: "empty-text", message: "原生文本内容为空，无法转换" }
  }

  const modelId = (options.defaultModel ?? DEFAULT_TEXT_NODE_MODEL).trim() || DEFAULT_TEXT_NODE_MODEL
  const result: AiTextNodeShapeDescription = {
    type: "frame",
    x: finiteOr(shape.x, 0),
    y: finiteOr(shape.y, 0),
    props: {
      w: positiveOr(options.width, DEFAULT_TEXT_NODE_WIDTH),
      h: positiveOr(options.height, DEFAULT_TEXT_NODE_HEIGHT),
      name: "AI 文本",
    },
    meta: {
      kind: "text-node",
      asuiNode: "text-node",
      asuiMetaVersion: 1,
      modelId,
      prompt: "",
      content: text,
      updatedAt: options.migratedAt ?? new Date().toISOString(),
      ...(typeof shape.id === "string" && shape.id
        ? { migratedFromShapeId: shape.id }
        : {}),
    },
  }

  return { ok: true, shape: result, text }
}

// Descriptive alias for callers that use migration terminology.
export const migrateNativeTextShapeToAiTextNode = convertNativeTextShapeToAiTextNode
