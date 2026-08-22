/**
 * Rules shared by both storyboard expansions (script → images, images → video).
 *
 * They live in one place because both expansions must agree: a re-run may not
 * clobber the user's own wording, and a node's number must come from its shot
 * rather than from its position among the nodes that happened to survive
 * filtering. Numbering off the survivors is what detached video names from
 * their shots when a shot was skipped.
 */

export type ExpansionPromptInput = {
  /** The prompt compiled from the shot text. */
  readonly authoredPrompt: string
  readonly existingPrompt?: string
  readonly existingPromptIsManual?: boolean
}

export function resolveExpansionPrompt(input: ExpansionPromptInput): string {
  const manual = input.existingPromptIsManual ? input.existingPrompt?.trim() : ""
  return manual || input.authoredPrompt
}

/** `分镜 03 · 收尾` — the number is the shot's own index, one-based. */
export function storyboardNodeLabel(prefix: string, shotIndex: number, shotTitle: string) {
  const number = String(shotIndex + 1).padStart(2, "0")
  const title = shotTitle.trim()
  return title ? `${prefix} ${number} · ${title}` : `${prefix} ${number}`
}
