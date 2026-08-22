import { resolveExpansionPrompt, storyboardNodeLabel } from "./storyboard-expansion-rules"

/**
 * Plan the script → storyboard images link.
 *
 * Kept free of tldraw so the decisions — which shots produce a node, what each
 * node is called and prompted with, and what a re-run may overwrite — are
 * testable on their own. The caller applies the plan to the canvas.
 */

export type StoryboardImageSource = {
  readonly shotId: string
  readonly shotIndex: number
  readonly shotTitle: string
  /** Raw shot visual; a shot without one has nothing to render. */
  readonly visual: string
  /** Prompt compiled from the shot by buildStoryboardShotPrompt(). */
  readonly prompt: string
  readonly existingImageNodeId?: string
  readonly existingPromptIsManual?: boolean
  readonly existingPrompt?: string
  readonly alreadyConnected?: boolean
}

export type StoryboardImagePlanEntry = {
  readonly shotId: string
  readonly shotIndex: number
  readonly action: "create" | "update"
  readonly imageNodeId?: string
  readonly prompt: string
  readonly nodeName: string
  readonly needsConnection: boolean
}

export type StoryboardImagePlan = {
  readonly entries: readonly StoryboardImagePlanEntry[]
  /** Shots left out because they carry no visual. */
  readonly skippedShotIds: readonly string[]
  readonly createdCount: number
}

export function planStoryboardImageExpansion(
  sources: readonly StoryboardImageSource[]
): StoryboardImagePlan {
  const ordered = [...sources].sort((left, right) => left.shotIndex - right.shotIndex)
  const entries: StoryboardImagePlanEntry[] = []
  const skippedShotIds: string[] = []
  let createdCount = 0

  for (const source of ordered) {
    if (!source.visual.trim()) {
      skippedShotIds.push(source.shotId)
      continue
    }

    const action = source.existingImageNodeId ? "update" : "create"
    if (action === "create") createdCount += 1

    entries.push({
      shotId: source.shotId,
      shotIndex: source.shotIndex,
      action,
      ...(source.existingImageNodeId ? { imageNodeId: source.existingImageNodeId } : {}),
      prompt: resolveExpansionPrompt({
        authoredPrompt: source.prompt,
        existingPrompt: source.existingPrompt,
        existingPromptIsManual: source.existingPromptIsManual,
      }),
      nodeName: storyboardNodeLabel("分镜", source.shotIndex, source.shotTitle),
      needsConnection: !source.alreadyConnected,
    })
  }

  return { entries, skippedShotIds, createdCount }
}
