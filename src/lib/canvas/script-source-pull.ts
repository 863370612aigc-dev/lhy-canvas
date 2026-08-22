/**
 * Pull upstream story text into a script node's source.
 *
 * The pull is explicit — the user presses 从上游取用 — so it replaces the
 * script source outright instead of merging. Merging would leave the script
 * matching neither the upstream text nor what the user wrote, and undo already
 * covers a mistaken pull. Splitting into shots stays a separate action so each
 * link of the chain can be re-run on its own.
 */

export type ScriptSourcePullInput = {
  readonly upstreamTexts: readonly string[]
  readonly currentSourceText: string
}

export type ScriptSourcePullReason = "pulled" | "empty" | "unchanged"

export type ScriptSourcePull = {
  readonly nextSourceText: string
  readonly changed: boolean
  readonly reason: ScriptSourcePullReason
}

export function resolveScriptSourcePull(input: ScriptSourcePullInput): ScriptSourcePull {
  const parts = Array.from(
    new Set(input.upstreamTexts.map((text) => text.trim()).filter(Boolean))
  )
  const nextSourceText = parts.join("\n\n")

  if (!nextSourceText) {
    // Never let an empty upstream wipe text the user already typed.
    return { nextSourceText: input.currentSourceText, changed: false, reason: "empty" }
  }

  if (nextSourceText === input.currentSourceText.trim()) {
    return { nextSourceText: input.currentSourceText, changed: false, reason: "unchanged" }
  }

  return { nextSourceText, changed: true, reason: "pulled" }
}
