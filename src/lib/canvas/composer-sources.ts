/**
 * The chips a generation composer shows for everything feeding this node.
 *
 * A node's inputs arrive from two different places — links drawn on the canvas
 * and files dropped into the composer — but to the user they are one list: the
 * material this generation will run on. Numbering them together is what makes
 * a prompt like "参考 2 的构图" mean anything, so the ordinal is assigned here
 * once, over the merged list, rather than per source.
 *
 * Linked sources come first and are not removable from the composer: they are
 * owned by the connection, and the way to drop one is to cut the link.
 */

import type { ReferenceImage } from "@/lib/canvas/types"

export type ComposerSourceKind = "text" | "image" | "video" | "script" | "audio"

/** `pending` is an upstream node that is connected but has produced nothing yet. */
export type ComposerSourceState = "fresh" | "stale" | "missing" | "pending"

export type ComposerTextSource = {
  readonly id: string
  /** Override for self-references such as the selected node's current result. */
  readonly label?: string
  /** Empty while the upstream node has not produced text yet. */
  readonly excerpt?: string
  readonly state: ComposerSourceState
  /** Script nodes carry structured shots; they get their own chip icon. */
  readonly kind?: Extract<ComposerSourceKind, "text" | "script">
}

export type ComposerSource = {
  readonly id: string
  /** 1-based ordinal drawn on the chip. */
  readonly index: number
  readonly kind: ComposerSourceKind
  readonly label: string
  readonly detail: string
  readonly previewSrc?: string
  readonly state: ComposerSourceState
  readonly removable: boolean
}

const EXCERPT_LENGTH = 80

const STATE_DETAIL: Readonly<Record<ComposerSourceState, string>> = {
  fresh: "引用有效",
  stale: "上游已更新，仍会用当前内容生成",
  missing: "来源已删除",
  pending: "上游尚未生成，本次不会带上",
}

function excerptOf(value: string | undefined): string {
  const text = value?.trim() ?? ""
  if (!text) return ""
  const characters = Array.from(text)
  return characters.length <= EXCERPT_LENGTH
    ? text
    : `${characters.slice(0, EXCERPT_LENGTH).join("")}…`
}

function textLabel(source: ComposerTextSource): string {
  return source.label?.trim() || (source.kind === "script" ? "脚本引用" : "文本引用")
}

export function buildComposerSources(input: {
  readonly linkedText?: readonly ComposerTextSource[]
  readonly linkedMedia?: readonly ReferenceImage[]
  readonly uploads?: readonly ReferenceImage[]
}): ComposerSource[] {
  const linkedText = input.linkedText ?? []
  const linkedMedia = input.linkedMedia ?? []
  const uploads = input.uploads ?? []

  const fromText = linkedText.map<Omit<ComposerSource, "index">>((source) => {
    const excerpt = excerptOf(source.excerpt)
    return {
      id: source.id,
      kind: source.kind ?? "text",
      label: textLabel(source),
      detail: excerpt || STATE_DETAIL[source.state],
      state: source.state,
      removable: false,
    }
  })

  const toMedia = (image: ReferenceImage, removable: boolean): Omit<ComposerSource, "index"> => ({
    id: image.id,
    kind: image.mediaType === "video" ? "video" : "image",
    label: image.name || (image.mediaType === "video" ? "视频引用" : "图片引用"),
    detail: image.name || "",
    ...(image.src ? { previewSrc: image.src } : {}),
    state: "fresh",
    removable,
  })

  return [
    ...fromText,
    ...linkedMedia.map((image) => toMedia(image, false)),
    ...uploads.map((image) => toMedia(image, true)),
  ].map((source, position) => ({ ...source, index: position + 1 }))
}
