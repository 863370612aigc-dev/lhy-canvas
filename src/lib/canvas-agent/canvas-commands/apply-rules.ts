import type { CanvasMeta, ImageVersion } from "@/lib/canvas/types"

/** The node ref the canvas used before prompt nodes carried one. */
export const LEGACY_PROMPT_NODE_REF = "professional-prompt"

export type AgentBatchStatus = "applied" | "partial" | "rejected"

/**
 * How a batch of canvas commands turned out, as the task list reads it.
 *
 * Written inline at the end of the apply loop before, untested, while being
 * the value that decides whether a task shows as done, degraded, or failed.
 *
 * The rule to hold on to: "rejected" means the batch produced nothing the user
 * can see. Today every batch a builder emits leads with a create command, so
 * an empty result really does imply every create threw — but that is an
 * assumption held in the builders, not here. A batch of only connect/focus
 * commands would report "rejected" with no errors, which reads as a failure
 * that never happened. If such a batch ever becomes possible, this is the
 * rule to revisit, not the call site.
 */
export function resolveAgentBatchStatus(input: {
  readonly resultCount: number
  readonly errorCount: number
}): AgentBatchStatus {
  if (input.resultCount === 0) return "rejected"
  return input.errorCount > 0 ? "partial" : "applied"
}

/**
 * The canvas's version list after an Agent batch writes images into it.
 *
 * A re-run hands back the same version ids, so incoming versions replace the
 * ones already held rather than appending beside them — otherwise retrying a
 * task would grow the list with duplicates that all point at one image.
 * Replacements move to the end, which is where the newest results belong.
 */
export function mergeAgentImageVersions(
  current: readonly ImageVersion[],
  incoming: readonly ImageVersion[]
): ImageVersion[] {
  if (incoming.length === 0) return [...current]
  const incomingIds = new Set(incoming.map((version) => version.versionId))
  return [
    ...current.filter((version) => !incomingIds.has(version.versionId)),
    ...incoming,
  ]
}

/**
 * Whether an existing prompt node is the one this command should update.
 *
 * A node written before prompt nodes carried a `nodeRef` has none stored; it
 * is still the professional-prompt node for its task, so it is matched by that
 * ref rather than left behind for a duplicate to appear next to it.
 */
export function matchesAgentPromptNode(input: {
  readonly meta: CanvasMeta
  readonly taskId: string
  readonly nodeRef: string
}): boolean {
  if (input.meta.agentTaskId !== input.taskId) return false
  const storedRef = input.meta.agentPromptNodeRef
  if (storedRef === input.nodeRef) return true
  return !storedRef && input.nodeRef === LEGACY_PROMPT_NODE_REF
}

/**
 * The provenance an Agent batch stamps on a node it created.
 *
 * An image lands as two shapes — the holder and the image inside it — and both
 * are stamped from this one value so a result can always be traced back to the
 * task and artifact that produced it, whichever shape the user selects.
 */
export function agentArtifactMeta(input: {
  readonly existingMeta?: CanvasMeta
  readonly taskId: string
  readonly artifactId: string
}): CanvasMeta {
  return {
    ...input.existingMeta,
    agentTaskId: input.taskId,
    agentArtifactId: input.artifactId,
  }
}
