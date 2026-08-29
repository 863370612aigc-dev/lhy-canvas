import type { Bounds } from "./types"
import { findClearPlacement } from "./geometry"

/**
 * A tldraw `shape.meta` value. Declared here rather than imported from
 * @tldraw/utils, which is only a transitive dependency; structural typing
 * keeps this compatible with whatever version tldraw resolves to.
 */
export type CanvasMetaValue =
  | boolean
  | null
  | string
  | number
  | CanvasMetaValue[]
  | CanvasMeta
export interface CanvasMeta {
  [key: string]: CanvasMetaValue | undefined
}

/** Meta contract version stamped onto every node this canvas writes back. */
export const ASUI_META_VERSION = 1

/**
 * Gap kept between a source image and the version generated from it, so the
 * pair reads as "before and after" rather than as one crowded cluster.
 */
export const VERSION_PLACEMENT_MARGIN = 190

/** Gap between the extra images produced by a single multi-count run. */
export const ADDITIONAL_VERSION_GAP = 48

/** A result dropped into the viewport never covers more than this share of it. */
export const VIEWPORT_PLACEMENT_WIDTH_RATIO = 0.4
export const VIEWPORT_PLACEMENT_MIN_WIDTH = 240
export const VIEWPORT_PLACEMENT_MIN_HEIGHT = 120

/**
 * Where a generated image lands, decided once for every path that writes a
 * result back onto the canvas.
 *
 * Filling a holder, generating from one annotation, generating from all
 * annotations and receiving a Codex result each used to decide this inline.
 * The three that place beside a source image had the obstacle sweep and the
 * 190px margin written out separately, so a change to how results are spaced
 * only landed on whichever path the author happened to be editing.
 */
export type WritebackTarget =
  /** A source image is on the page: place the new version clear of it. */
  | {
      readonly kind: "beside-source"
      readonly sourceImageId: string
      readonly annotationIds: readonly string[]
    }
  /** No source, but the selected holder can receive the image directly. */
  | { readonly kind: "into-holder"; readonly holderId: string }
  /** Nothing to anchor to: drop it in the middle of what the user is looking at. */
  | { readonly kind: "viewport-center" }

export type WritebackTargetInput = {
  /** Source image id, already resolved by the caller, when it is still on the page. */
  readonly sourceImageId?: string | null
  /** False when the source id no longer resolves to page bounds. */
  readonly sourceHasBounds?: boolean
  /** Selected holder id, set only when it is an image holder that still has bounds. */
  readonly selectedHolderId?: string | null
  readonly annotationIds?: readonly string[]
}

/**
 * A stale source id is treated as no source at all: the id can outlive the
 * shape when the user deletes the original while a generation is in flight,
 * and anchoring to bounds that no longer exist would strand the result
 * off-screen.
 */
export function resolveWritebackTarget(input: WritebackTargetInput): WritebackTarget {
  if (input.sourceImageId && input.sourceHasBounds) {
    return {
      kind: "beside-source",
      sourceImageId: input.sourceImageId,
      annotationIds: input.annotationIds ?? [],
    }
  }

  if (input.selectedHolderId) {
    return { kind: "into-holder", holderId: input.selectedHolderId }
  }

  return { kind: "viewport-center" }
}

/**
 * Free space next to a source image, at the shared version margin.
 *
 * `obstacles` is every other shape's page bounds; the source itself is left
 * out by the caller so the anchor does not block its own placement.
 */
export function resolveVersionPlacement({
  anchor,
  obstacles,
  width,
  height,
}: {
  readonly anchor: Bounds
  readonly obstacles: readonly Bounds[]
  readonly width?: number
  readonly height?: number
}): Bounds {
  return findClearPlacement({
    anchor,
    width: width ?? anchor.w,
    height: height ?? anchor.h,
    obstacles: [...obstacles],
    margin: VERSION_PLACEMENT_MARGIN,
  })
}

/**
 * Where the Nth extra image of a multi-count run goes: a row to the right of
 * the first result. `index` is zero-based across the extras, so the first
 * extra sits one full step over rather than on top of the original.
 */
export function resolveAdditionalVersionPlacement({
  base,
  index,
}: {
  readonly base: Bounds
  readonly index: number
}): Bounds {
  return {
    x: base.x + (base.w + ADDITIONAL_VERSION_GAP) * (index + 1),
    y: base.y,
    w: base.w,
    h: base.h,
  }
}

/**
 * Centre a result in the viewport, capped so a large image cannot fill the
 * screen and clamped so a thin one stays clickable. Aspect ratio is taken
 * from the image itself; a zero width falls back to a square rather than
 * dividing by zero.
 */
export function resolveViewportCenteredPlacement({
  image,
  viewport,
}: {
  readonly image: { readonly width: number; readonly height: number }
  readonly viewport: Bounds
}): Bounds {
  const width = Math.min(
    image.width,
    Math.max(VIEWPORT_PLACEMENT_MIN_WIDTH, viewport.w * VIEWPORT_PLACEMENT_WIDTH_RATIO)
  )
  const aspect = image.height / Math.max(1, image.width)
  const height = Math.max(VIEWPORT_PLACEMENT_MIN_HEIGHT, width * aspect)

  return {
    x: viewport.x + viewport.w / 2 - width / 2,
    y: viewport.y + viewport.h / 2 - height / 2,
    w: width,
    h: height,
  }
}

export type HolderGenerationMeta = {
  readonly modelId: string
  readonly prompt: string
  readonly resolvedPrompt: string
  readonly imageGenerationSettings: CanvasMetaValue
}

/**
 * The meta an image holder carries after a result lands inside it.
 *
 * `latestImageShapeId` and `latestVersionId` are what the rest of the canvas
 * reads to find the current image, so both must move together — writing one
 * without the other leaves the holder pointing at a version whose shape is
 * gone. `generation` is present only when the run originated on this canvas;
 * a result handed back by Codex keeps whatever prompt and model the holder
 * already recorded instead of overwriting them with the caller's state.
 */
export function composeHolderMeta({
  existingMeta,
  imageShapeId,
  versionId,
  generation,
}: {
  readonly existingMeta?: CanvasMeta
  readonly imageShapeId: string
  readonly versionId: string
  readonly generation?: HolderGenerationMeta
}): CanvasMeta {
  return {
    ...existingMeta,
    kind: "image-holder",
    asuiNode: "image-holder",
    asuiMetaVersion: ASUI_META_VERSION,
    latestImageShapeId: imageShapeId,
    latestVersionId: versionId,
    ...(generation
      ? {
          modelId: generation.modelId,
          prompt: generation.prompt,
          resolvedPrompt: generation.resolvedPrompt,
          imageGenerationSettings: generation.imageGenerationSettings,
        }
      : {}),
  }
}
