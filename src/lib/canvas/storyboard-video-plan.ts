import { resolveExpansionPrompt } from "./storyboard-expansion-rules"

/**
 * Plan the last link of the production chain: storyboard images to video nodes.
 *
 * Kept free of tldraw so the rules — which shots can become video, what prompt
 * and duration each one gets, and what a re-run may overwrite — stay testable
 * on their own. The caller applies the plan to the canvas.
 */

/** Video generation accepts 4-15s, while a storyboard shot may be 1-60s. */
export const VIDEO_DURATION_MIN_SECONDS = 4
export const VIDEO_DURATION_MAX_SECONDS = 15

export type StoryboardVideoSource = {
  readonly shotId: string
  readonly shotIndex: number
  readonly shotTitle: string
  /** Shot prompt already compiled by buildStoryboardShotPrompt(). */
  readonly prompt: string
  readonly shotDurationSeconds: number
  readonly imageNodeId: string
  /** Image-to-video needs a real frame; a pending image cannot be a source. */
  readonly hasGeneratedImage: boolean
  readonly existingVideoNodeId?: string
  readonly existingPromptIsManual?: boolean
  readonly existingPrompt?: string
}

export type StoryboardVideoPlanEntry = {
  readonly shotId: string
  /** The shot's own index, so skipped shots never renumber the survivors. */
  readonly shotIndex: number
  readonly shotTitle: string
  readonly imageNodeId: string
  readonly action: "create" | "update"
  readonly videoNodeId?: string
  readonly prompt: string
  readonly durationSeconds: number
  /** True when the shot duration fell outside the video range and was moved. */
  readonly durationAdjusted: boolean
}

export type StoryboardVideoPlan = {
  readonly entries: readonly StoryboardVideoPlanEntry[]
  /** Shots left out because their image has not generated yet. */
  readonly skippedShotIds: readonly string[]
}

function clampVideoDuration(seconds: number) {
  const rounded = Number.isFinite(seconds) ? Math.round(seconds) : VIDEO_DURATION_MIN_SECONDS
  return Math.min(VIDEO_DURATION_MAX_SECONDS, Math.max(VIDEO_DURATION_MIN_SECONDS, rounded))
}

export function planStoryboardVideoExpansion(
  sources: readonly StoryboardVideoSource[]
): StoryboardVideoPlan {
  const ordered = [...sources].sort((left, right) => left.shotIndex - right.shotIndex)
  const entries: StoryboardVideoPlanEntry[] = []
  const skippedShotIds: string[] = []

  for (const source of ordered) {
    if (!source.hasGeneratedImage) {
      skippedShotIds.push(source.shotId)
      continue
    }

    const durationSeconds = clampVideoDuration(source.shotDurationSeconds)
    const prompt = resolveExpansionPrompt({
      authoredPrompt: source.prompt,
      existingPrompt: source.existingPrompt,
      existingPromptIsManual: source.existingPromptIsManual,
    })

    entries.push({
      shotId: source.shotId,
      shotIndex: source.shotIndex,
      shotTitle: source.shotTitle,
      imageNodeId: source.imageNodeId,
      action: source.existingVideoNodeId ? "update" : "create",
      ...(source.existingVideoNodeId ? { videoNodeId: source.existingVideoNodeId } : {}),
      prompt,
      durationSeconds,
      durationAdjusted: durationSeconds !== Math.round(source.shotDurationSeconds),
    })
  }

  return { entries, skippedShotIds }
}
