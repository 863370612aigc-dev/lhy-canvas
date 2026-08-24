import { describe, expect, it } from "vitest"

import {
  checkReferenceUsage,
  resolveModelCapabilities,
} from "./model-capabilities"

describe("model capabilities", () => {
  it("matches a known family regardless of the version suffix", () => {
    // Vertex ships both -001 and -preview suffixes for the same family, and
    // which one is current changes; matching the family avoids guessing.
    for (const id of ["veo-3.1-generate-001", "veo-3.1-generate-preview"]) {
      const info = resolveModelCapabilities(id)
      expect(info.source).toBe("catalog")
      expect(info.capabilities).toContain("image-to-video")
    }
  })

  it("reports an unknown model as unknown rather than guessing", () => {
    const info = resolveModelCapabilities("some-vendor/mystery-model")
    expect(info.source).toBe("unknown")
    expect(info.capabilities).toEqual([])
  })

  it("knows Veo 3.1 takes subject references but not style references", () => {
    const info = resolveModelCapabilities("veo-3.1-generate-001")
    expect(info.capabilities).toContain("subject-reference")
    expect(info.capabilities).not.toContain("style-reference")
    expect(info.maxReferenceImages).toBe(3)
  })

  it("knows Gemini image models accept reference images for editing", () => {
    const info = resolveModelCapabilities("gemini-3.1-flash-image")
    expect(info.capabilities).toContain("image-editing")
  })

  it("lets a manual override win over the table", () => {
    const info = resolveModelCapabilities("veo-3.1-generate-001", {
      "veo-3.1-generate-001": { capabilities: ["text-to-video"], maxReferenceImages: 0 },
    })
    expect(info.source).toBe("manual")
    expect(info.capabilities).toEqual(["text-to-video"])
  })

  it("lets a manual override describe an unknown model", () => {
    const info = resolveModelCapabilities("some-vendor/mystery-model", {
      "some-vendor/mystery-model": { capabilities: ["image-to-video"] },
    })
    expect(info.source).toBe("manual")
    expect(info.capabilities).toContain("image-to-video")
  })
})

describe("reference usage check", () => {
  it("stays quiet when no references are attached", () => {
    const check = checkReferenceUsage({
      modelId: "veo-3.1-generate-001",
      slot: "video",
      referenceCount: 0,
    })
    expect(check.warning).toBeUndefined()
  })

  it("stays quiet when the model accepts the references", () => {
    const check = checkReferenceUsage({
      modelId: "veo-3.1-generate-001",
      slot: "video",
      referenceCount: 1,
    })
    expect(check.willUseReferences).toBe(true)
    expect(check.warning).toBeUndefined()
  })

  it("warns that a text-only video model will ignore the storyboard frame", () => {
    // This is the failure mode the storyboard chain walks into: the images
    // are sent, silently dropped, and the user pays for unrelated video.
    const check = checkReferenceUsage({
      modelId: "text-only-video",
      slot: "video",
      referenceCount: 1,
      overrides: { "text-only-video": { capabilities: ["text-to-video"] } },
    })
    expect(check.willUseReferences).toBe(false)
    expect(check.warning).toContain("忽略")
  })

  it("warns when more references are attached than the model accepts", () => {
    const check = checkReferenceUsage({
      modelId: "veo-3.1-generate-001",
      slot: "video",
      referenceCount: 5,
    })
    expect(check.warning).toContain("3")
  })

  it("says it cannot confirm an unknown model instead of claiming either way", () => {
    const check = checkReferenceUsage({
      modelId: "some-vendor/mystery-model",
      slot: "image",
      referenceCount: 2,
    })
    expect(check.unknown).toBe(true)
    expect(check.warning).toContain("无法确认")
    // Not knowing must not read as "this will work".
    expect(check.willUseReferences).toBe(false)
  })

  it("checks image editing for the image slot, not video capability", () => {
    const check = checkReferenceUsage({
      modelId: "gemini-3.1-flash-image",
      slot: "image",
      referenceCount: 2,
    })
    expect(check.willUseReferences).toBe(true)
    expect(check.warning).toBeUndefined()
  })
})
