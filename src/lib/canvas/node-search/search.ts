import { matchCommand } from "../command-palette/match"

/**
 * The kinds of node a search can turn up.
 *
 * These are the kinds a person thinks in — "the video", "that script" — not
 * the shape types the canvas stores. A result labelled `frame` would tell the
 * user nothing about which thing on their canvas it is.
 */
export type SearchableNodeKind = "image" | "video" | "text" | "script" | "annotation" | "other"

export type SearchableNode = {
  readonly nodeId: string
  readonly kind: SearchableNodeKind
  /** The prompt, the written text, whatever the node is *about*. */
  readonly text?: string
  /** Page bounds, so the caller can move the camera to it. */
  readonly bounds?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
  /** False for a placeholder still waiting on its result. */
  readonly ready?: boolean
}

export type NodeSearchResult = {
  readonly node: SearchableNode
  readonly score: number
  /** A window of the text around the match, not the start of it. */
  readonly snippet: string
  /** Where the match sits inside `snippet`, for highlighting. */
  readonly range: readonly [number, number] | null
  readonly kindLabel: string
}

export const NODE_SEARCH_LIMIT = 20

/** How much text a result line shows around the match. */
export const NODE_SEARCH_SNIPPET_WIDTH = 64

/** Shown instead of a snippet for a node that carries no text at all. */
export const NODE_SEARCH_NO_TEXT = "（没有文字内容）"

export const NODE_KIND_LABELS: Record<SearchableNodeKind, string> = {
  image: "图片",
  video: "视频",
  text: "文本",
  script: "脚本",
  annotation: "标注",
  other: "节点",
}

/**
 * A window of text centred on the match.
 *
 * A script node can hold two thousand characters; showing its first sixty
 * would preview text that has nothing to do with why the node was found. The
 * window is nudged back from the edges so a match near the end still gets a
 * full-width line rather than a stub.
 */
export function snippetAround(
  text: string,
  range: readonly [number, number] | null,
  width = NODE_SEARCH_SNIPPET_WIDTH
): { snippet: string; range: readonly [number, number] | null } {
  const characters = [...text]
  if (characters.length <= width) {
    return { snippet: text, range }
  }
  if (!range) {
    return { snippet: `${characters.slice(0, width).join("")}…`, range: null }
  }

  const matchLength = range[1] - range[0]
  const slack = Math.max(0, width - matchLength)
  const start = Math.min(
    Math.max(0, range[0] - Math.floor(slack / 2)),
    Math.max(0, characters.length - width)
  )
  const end = Math.min(characters.length, start + width)
  const head = start > 0 ? "…" : ""
  const tail = end < characters.length ? "…" : ""

  return {
    snippet: `${head}${characters.slice(start, end).join("")}${tail}`,
    range: [range[0] - start + head.length, range[1] - start + head.length],
  }
}

/**
 * Find nodes on the canvas by what they say.
 *
 * An empty query returns nothing, unlike the command palette. The palette's
 * commands are a curated list worth browsing; a canvas's nodes are not — a
 * hundred rows of "图片" is noise, and the useful default is to say what to
 * type instead.
 *
 * Placeholders and failed nodes stay searchable. Finding the node that did not
 * produce anything is frequently the whole reason someone is searching.
 */
export function searchCanvasNodes(input: {
  readonly nodes: readonly SearchableNode[]
  readonly query: string
  readonly limit?: number
}): NodeSearchResult[] {
  const query = input.query.trim()
  if (!query) return []

  const limit = Math.max(0, Math.trunc(input.limit ?? NODE_SEARCH_LIMIT))
  const results: NodeSearchResult[] = []

  for (const node of input.nodes) {
    const text = node.text?.trim() ?? ""
    const match = matchCommand(query, {
      label: text,
      keywords: [NODE_KIND_LABELS[node.kind]],
    })
    if (!match) continue

    // A node can be found by its kind alone ("视频"), in which case there is
    // no text to preview and an empty line would read as a broken result.
    const windowed = text
      ? snippetAround(text, match.range)
      : { snippet: NODE_SEARCH_NO_TEXT, range: null }
    results.push({
      node,
      score: match.score,
      snippet: windowed.snippet,
      range: windowed.range,
      kindLabel: NODE_KIND_LABELS[node.kind],
    })
  }

  // Stable sort: equal scores keep the order the caller supplied, which is the
  // canvas's own draw order, so the list does not reshuffle between keystrokes.
  results.sort((a, b) => b.score - a.score)
  return results.slice(0, limit)
}
