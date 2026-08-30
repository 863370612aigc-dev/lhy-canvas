/**
 * How a query is scored against one command.
 *
 * The scale is arbitrary; only the ordering means anything, and the tests
 * assert the ordering rather than the numbers, so these can be retuned without
 * rewriting the suite.
 */
const EXACT = 1000
const PREFIX = 800
const WORD_START = 640
const SUBSTRING = 480
const SUBSEQUENCE = 240

/**
 * Which field a match landed in.
 *
 * A hit on the visible label outranks a hit on a hidden alias: the user is
 * looking at the label, so a result whose label does not obviously contain
 * what they typed reads as noise even when the alias match was exact.
 */
const FIELD_WEIGHT = { label: 1, keywords: 0.75, section: 0.5 } as const
export type CommandField = keyof typeof FIELD_WEIGHT

/** Characters after which a new "word" begins, for word-start scoring. */
const WORD_BOUNDARY = /[\s\-_/·:]/

export type CommandMatch = {
  readonly score: number
  /**
   * Where the query sits in the label, for highlighting, **in code points** —
   * not UTF-16 units. Null when the match was not a contiguous run in the
   * label.
   *
   * Code points because every consumer of this range slices with `[...text]`
   * to avoid cutting an emoji in half; handing them a UTF-16 index would move
   * the underline one place left for every astral character before the match.
   */
  readonly range: readonly [number, number] | null
}

export type MatchableCommand = {
  readonly label: string
  readonly section?: string
  readonly keywords?: readonly string[]
}

const CJK = /[㐀-鿿豈-﫿぀-ヿ]/

/**
 * Whether a query should be matched as whole characters rather than fuzzily.
 *
 * Subsequence matching is built for typing `gp` and meaning `generate project`
 * — it works because latin words are many characters long. A Chinese label is
 * two or three characters, each carrying a word's worth of meaning, so treating
 * them as a subsequence makes almost every query match almost every command.
 * For CJK the honest match is containment.
 */
export function isCjkQuery(query: string): boolean {
  return CJK.test(query)
}

function positionPenalty(index: number) {
  // A hit near the start is more likely the word the user meant. Bounded, so a
  // long alias list cannot push a real match below a weaker one.
  return Math.min(60, index * 4)
}

function scoreIn(haystack: string, query: string): { score: number; index: number } | null {
  if (!query) return { score: 0, index: 0 }
  const index = haystack.indexOf(query)

  if (index === 0) {
    return { score: haystack.length === query.length ? EXACT : PREFIX, index }
  }
  if (index > 0) {
    const wordStart = WORD_BOUNDARY.test(haystack[index - 1] ?? "")
    return { score: (wordStart ? WORD_START : SUBSTRING) - positionPenalty(index), index }
  }
  if (isCjkQuery(query)) return null

  // Subsequence: every query character in order, penalised for the gaps
  // between them, so `abc` scores better in "abcx" than in "axbxc".
  let cursor = 0
  let gaps = 0
  let first = -1
  for (const character of query) {
    const found = haystack.indexOf(character, cursor)
    if (found === -1) return null
    if (first === -1) first = found
    if (cursor > 0) gaps += found - cursor
    cursor = found + 1
  }
  return { score: Math.max(40, SUBSEQUENCE - gaps * 8 - positionPenalty(first)), index: -1 }
}

/**
 * Score one command against a query, or return null if it does not match.
 *
 * An empty query matches everything with an equal score, which lets the caller
 * order the untouched palette by recency alone.
 */
export function matchCommand(query: string, command: MatchableCommand): CommandMatch | null {
  const needle = query.trim().toLowerCase()
  const label = command.label.toLowerCase()

  if (!needle) return { score: 0, range: null }

  let best: { score: number; field: CommandField; index: number } | null = null

  const consider = (haystack: string, field: CommandField) => {
    const hit = scoreIn(haystack, needle)
    if (!hit) return
    const weighted = hit.score * FIELD_WEIGHT[field]
    if (!best || weighted > best.score) {
      best = { score: weighted, field, index: field === "label" ? hit.index : -1 }
    }
  }

  consider(label, "label")
  for (const keyword of command.keywords ?? []) consider(keyword.toLowerCase(), "keywords")
  if (command.section) consider(command.section.toLowerCase(), "section")

  if (!best) return null
  const resolved: { score: number; field: CommandField; index: number } = best
  if (resolved.index < 0) {
    // Only a contiguous hit in the label can be highlighted honestly; a
    // subsequence spread across the string would underline nearly all of it.
    return { score: Math.round(resolved.score), range: null }
  }

  const start = [...label.slice(0, resolved.index)].length
  return {
    score: Math.round(resolved.score),
    range: [start, start + [...needle].length],
  }
}
