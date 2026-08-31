import type { ResolvedAnnotation } from "./annotations"

/**
 * What the user asked for when they generated from annotations: one annotation
 * they clicked "生成" beside, or every annotation collected on one image.
 */
export type AnnotationEditIntent =
  | {
      readonly kind: "single"
      readonly imageId: string
      readonly versionId: string
      readonly annotationId: string
    }
  | {
      readonly kind: "multi"
      readonly imageId: string
      readonly versionId: string
      readonly annotations: readonly ResolvedAnnotation[]
    }

export type AnnotationEditPlan = {
  readonly kind: AnnotationEditIntent["kind"]
  readonly imageId: string
  readonly versionId: string
  /**
   * The annotations driving this edit. The same list both seeds the
   * related-annotation lookup and is linked back from the result, so the
   * version link can never disagree with what was actually sent.
   */
  readonly annotationIds: readonly string[]
  readonly overlayLabel: string
  readonly overlayPhase: "composing" | "solving"
  /** Extra status line, set only when the run is worth narrating. */
  readonly statusDetail?: string
  /** Console label used when the run fails. */
  readonly failureLabel: string
}

/**
 * One description of an annotation-driven edit, whatever the user clicked.
 *
 * Generating from one annotation and generating from all of them are the same
 * operation at N=1 and N>1, but they were written as two near-identical
 * bodies: same placement, same reference export, same write-back, differing
 * only in the overlay copy and in which ids got linked. Keeping the seed list
 * and the link list as one field is deliberate — they were built from separate
 * expressions before, which is exactly how they could drift apart.
 */
export function resolveAnnotationEditPlan(intent: AnnotationEditIntent): AnnotationEditPlan {
  if (intent.kind === "single") {
    return {
      kind: "single",
      imageId: intent.imageId,
      versionId: intent.versionId,
      annotationIds: [intent.annotationId],
      overlayLabel: "正在生成新版本",
      overlayPhase: "composing",
      failureLabel: "Failed to generate from annotation",
    }
  }

  return {
    kind: "multi",
    imageId: intent.imageId,
    versionId: intent.versionId,
    annotationIds: intent.annotations.map((annotation) => annotation.annotationId),
    overlayLabel: "正在整合多个标注",
    overlayPhase: "solving",
    statusDetail: "正在整合多个标注",
    failureLabel: "Failed to generate from annotations",
  }
}
