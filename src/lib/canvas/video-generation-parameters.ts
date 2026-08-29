import { resolveNodeModelId } from "./node-model"

export const VIDEO_RESOLUTION_VALUES = ["480p", "720p", "1080p", "4K"] as const

export type VideoGenerationResolution = (typeof VIDEO_RESOLUTION_VALUES)[number]

export type VideoGenerationParameters = {
  readonly prompt: string
  readonly modelId: string
  readonly durationSeconds: number
  readonly resolution: VideoGenerationResolution
}

export type VideoGenerationParametersInput = {
  /** A task the provider has already accepted; see below. */
  readonly isResumableTask: boolean
  /** The node's recorded meta, from an earlier run when there was one. */
  readonly meta: Record<string, unknown>
  /** What the generation panel currently shows. */
  readonly fallback: VideoGenerationParameters
}

function isSupportedResolution(value: unknown): value is VideoGenerationResolution {
  return VIDEO_RESOLUTION_VALUES.includes(value as VideoGenerationResolution)
}

/**
 * The parameters a video run will actually use.
 *
 * A fresh run takes everything from the panel. Resuming a task the provider has
 * already accepted replays what that task recorded instead: the work is in
 * flight and paid for, and re-sending the panel's current values would poll one
 * task while describing another — a different model or duration than the one
 * being billed.
 *
 * Each parameter falls back on its own. A task that recorded a model but no
 * duration keeps its model and takes the panel's duration; treating the meta as
 * all-or-nothing would silently swap the model of a running job.
 *
 * Recorded values of the wrong type are ignored rather than trusted, because
 * meta survives across versions and reload.
 */
export function resolveVideoGenerationParameters(
  input: VideoGenerationParametersInput
): VideoGenerationParameters {
  const { isResumableTask, meta, fallback } = input

  if (!isResumableTask) return fallback

  const recordedPrompt =
    typeof meta.resolvedPrompt === "string"
      ? meta.resolvedPrompt
      : typeof meta.prompt === "string"
        ? meta.prompt
        : null

  return {
    prompt: recordedPrompt ?? fallback.prompt,
    modelId: resolveNodeModelId(meta, fallback.modelId),
    durationSeconds:
      typeof meta.durationSeconds === "number" ? meta.durationSeconds : fallback.durationSeconds,
    resolution: isSupportedResolution(meta.resolution) ? meta.resolution : fallback.resolution,
  }
}
