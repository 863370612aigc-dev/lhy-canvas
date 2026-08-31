import type { SliceCandidate, SliceMetadata } from "./schema"

/**
 * The parts of a slicing session an export needs. Narrower than the session
 * the canvas holds, so this rule does not depend on the component's state.
 */
export type SliceExportSource = {
  readonly sessionId: string
  readonly sourceHolderId: string
  readonly sourceImageId: string
  readonly sourceVersionId?: string
  readonly sourceWidth: number
  readonly sourceHeight: number
  readonly mode?: "automatic" | "manual"
}

/**
 * The provenance stamped onto every slice, on both the holder and the image.
 *
 * Written inline in the export loop before, which is how the two shapes could
 * come to carry different provenance for the same slice. `mode` falls back to
 * "manual" because the stored schema requires it and a session that never
 * announced a mode was driven by hand.
 */
export function buildSliceMetadata({
  source,
  candidate,
  createdAt,
}: {
  readonly source: SliceExportSource
  readonly candidate: SliceCandidate
  readonly createdAt: string
}): SliceMetadata {
  return {
    sourceHolderId: source.sourceHolderId,
    sourceImageId: source.sourceImageId,
    sourceVersionId: source.sourceVersionId,
    sessionId: source.sessionId,
    mode: source.mode ?? "manual",
    assetType: candidate.assetType,
    cropMode: candidate.cropMode,
    sourceRect: {
      x: candidate.x,
      y: candidate.y,
      width: candidate.width,
      height: candidate.height,
    },
    sourceImageSize: { width: source.sourceWidth, height: source.sourceHeight },
    createdAt,
  }
}

/**
 * The slice results a source holder points at after an export.
 *
 * Slicing the same image twice must not orphan the first run's results: the
 * new ids are added to what is already recorded, de-duplicated, with the
 * existing order kept so the oldest results stay first.
 */
export function mergeSliceResultHolderIds(
  existing: readonly string[],
  created: readonly string[]
): string[] {
  return [...new Set([...existing, ...created])]
}

/** A slice whose background is removed rather than simply cropped. */
export function needsTransparentCutout(candidate: SliceCandidate): boolean {
  return candidate.cropMode === "transparent"
}

/**
 * Whether an export has to reach for the cutout service at all.
 *
 * Starting it is expensive, so it runs only when some selected slice actually
 * asked for a transparent background.
 */
export function requiresCutoutService(
  candidates: readonly SliceCandidate[]
): boolean {
  return candidates.some(needsTransparentCutout)
}

/** The prompt recorded on a slice's image version. */
export function sliceVersionPrompt(candidate: SliceCandidate): string {
  return `切图：${candidate.name}`
}
