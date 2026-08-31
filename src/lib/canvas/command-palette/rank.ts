import { matchCommand, type CommandMatch, type MatchableCommand } from "./match"

/**
 * How much having used a command recently is worth.
 *
 * Deliberately small against the match scores in `match.ts`: recency decides
 * between comparable results and orders the untouched palette, but it must
 * never float a poor text match above a good one. A palette where the thing
 * you typed is not the top result stops being a palette.
 */
export const RECENCY_BOOST = 120
export const RECENT_LIMIT = 8

export type RankableCommand = MatchableCommand & {
  readonly id: string
  /** False when the command exists but cannot run right now. */
  readonly available?: boolean
}

export type RankedCommand<T extends RankableCommand> = {
  readonly command: T
  readonly score: number
  readonly range: CommandMatch["range"]
}

function recencyBonus(id: string, recentIds: readonly string[]) {
  const position = recentIds.indexOf(id)
  if (position === -1) return 0
  // Linear decay across the remembered list, so the most recent wins but the
  // eighth is still ahead of something never used.
  return Math.round(RECENCY_BOOST * (1 - position / Math.max(1, recentIds.length)))
}

/**
 * Order the palette for one query.
 *
 * Ties keep the registry's own order rather than falling back on the label:
  * the registry is curated, so its order already says which of two equally
 * good matches the user more likely wants, and preserving it is also what
 * stops the list reshuffling as the user types a character that changes
 * nothing.
 */
export function rankCommands<T extends RankableCommand>(input: {
  readonly commands: readonly T[]
  readonly query?: string
  readonly recentIds?: readonly string[]
  readonly limit?: number
}): RankedCommand<T>[] {
  const query = input.query ?? ""
  const recentIds = input.recentIds ?? []

  const ranked: RankedCommand<T>[] = []
  for (const command of input.commands) {
    if (command.available === false) continue
    const match = matchCommand(query, command)
    if (!match) continue
    ranked.push({
      command,
      score: match.score + recencyBonus(command.id, recentIds),
      range: match.range,
    })
  }

  // `sort` is stable, so equal scores keep the registry's order.
  ranked.sort((a, b) => b.score - a.score)
  const limit = input.limit
  return typeof limit === "number" && limit >= 0 ? ranked.slice(0, limit) : ranked
}

/**
 * Move a command to the front of the recent list.
 *
 * The list is a set with an order, not a log: running the same command twice
 * should not fill the palette with one entry.
 */
export function rememberCommand(
  recentIds: readonly string[],
  id: string,
  limit = RECENT_LIMIT
): string[] {
  return [id, ...recentIds.filter((entry) => entry !== id)].slice(0, Math.max(0, limit))
}

/** Where the recent list is kept. Matches the other canvas preference keys. */
export const COMMAND_RECENTS_KEY = "asui-canvas:command-recents"

/**
 * Read the recent list back from storage.
 *
 * Storage is editable by hand and survives across versions, so anything that
 * is not a list of plain strings is discarded rather than trusted — a stray
 * object in here would otherwise reach `indexOf` and quietly disable recency.
 */
export function parseRecentIds(raw: string | null | undefined, limit = RECENT_LIMIT): string[] {
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const ids = parsed.filter((entry): entry is string => typeof entry === "string" && entry !== "")
  return [...new Set(ids)].slice(0, Math.max(0, limit))
}
