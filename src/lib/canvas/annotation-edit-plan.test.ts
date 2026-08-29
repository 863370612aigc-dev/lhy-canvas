import { describe, expect, it } from "vitest"

import type { ResolvedAnnotation } from "./annotations"
import { resolveAnnotationEditPlan } from "./annotation-edit-plan"

const target = { imageId: "shape:image", versionId: "version-1" }

const annotation = (annotationId: string, text: string): ResolvedAnnotation => ({
  annotationId,
  text,
  ...target,
})

describe("annotation edit plan", () => {
  it("carries a single annotation through as a one-item list", () => {
    const plan = resolveAnnotationEditPlan({
      kind: "single",
      ...target,
      annotationId: "shape:a",
    })
    expect(plan.annotationIds).toEqual(["shape:a"])
    expect(plan.imageId).toBe(target.imageId)
    expect(plan.versionId).toBe(target.versionId)
  })

  it("collects every annotation id for a multi edit, in order", () => {
    const plan = resolveAnnotationEditPlan({
      kind: "multi",
      ...target,
      annotations: [annotation("shape:a", "改天空"), annotation("shape:b", "改衣服")],
    })
    expect(plan.annotationIds).toEqual(["shape:a", "shape:b"])
  })

  it("gives the two intents distinct overlay copy and phase", () => {
    const single = resolveAnnotationEditPlan({
      kind: "single",
      ...target,
      annotationId: "shape:a",
    })
    const multi = resolveAnnotationEditPlan({
      kind: "multi",
      ...target,
      annotations: [annotation("shape:a", "改天空")],
    })
    expect(single.overlayPhase).toBe("composing")
    expect(multi.overlayPhase).toBe("solving")
    expect(single.overlayLabel).not.toBe(multi.overlayLabel)
  })

  it("narrates only the multi run", () => {
    // The single run's overlay already says what is happening; the multi run
    // additionally reports that it is merging several annotations.
    expect(
      resolveAnnotationEditPlan({ kind: "single", ...target, annotationId: "shape:a" }).statusDetail
    ).toBeUndefined()
    expect(
      resolveAnnotationEditPlan({
        kind: "multi",
        ...target,
        annotations: [annotation("shape:a", "改天空")],
      }).statusDetail
    ).toBe("正在整合多个标注")
  })

  it("distinguishes the two failure labels", () => {
    const single = resolveAnnotationEditPlan({
      kind: "single",
      ...target,
      annotationId: "shape:a",
    })
    const multi = resolveAnnotationEditPlan({
      kind: "multi",
      ...target,
      annotations: [annotation("shape:a", "改天空")],
    })
    expect(single.failureLabel).not.toBe(multi.failureLabel)
  })

  it("treats a one-annotation multi edit as the same shape as a single edit", () => {
    // The two paths are the same operation at N=1; only the presentation
    // differs, never the ids that get sent and linked.
    const single = resolveAnnotationEditPlan({
      kind: "single",
      ...target,
      annotationId: "shape:a",
    })
    const multi = resolveAnnotationEditPlan({
      kind: "multi",
      ...target,
      annotations: [annotation("shape:a", "改天空")],
    })
    expect(multi.annotationIds).toEqual(single.annotationIds)
    expect(multi.imageId).toBe(single.imageId)
    expect(multi.versionId).toBe(single.versionId)
  })

  it("yields an empty id list for a multi edit with no annotations", () => {
    const plan = resolveAnnotationEditPlan({ kind: "multi", ...target, annotations: [] })
    expect(plan.annotationIds).toEqual([])
  })
})
