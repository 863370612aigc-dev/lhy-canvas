import { describe, expect, it } from "vitest"

import {
  VIDEO_DURATION_MAX_SECONDS,
  VIDEO_DURATION_MIN_SECONDS,
  planStoryboardVideoExpansion,
  type StoryboardVideoSource,
} from "./storyboard-video-plan"

function source(overrides: Partial<StoryboardVideoSource> = {}): StoryboardVideoSource {
  return {
    shotId: "shot-1",
    shotIndex: 0,
    shotTitle: "开场",
    prompt: "镜头：开场\n画面：城市清晨",
    shotDurationSeconds: 5,
    imageNodeId: "image-1",
    hasGeneratedImage: true,
    ...overrides,
  }
}

describe("storyboard video expansion plan", () => {
  it("creates one video entry per shot whose image has generated", () => {
    const plan = planStoryboardVideoExpansion([source()])

    expect(plan.entries).toEqual([
      {
        shotId: "shot-1",
        shotIndex: 0,
        shotTitle: "开场",
        imageNodeId: "image-1",
        action: "create",
        prompt: "镜头：开场\n画面：城市清晨",
        durationSeconds: 5,
        durationAdjusted: false,
      },
    ])
    expect(plan.skippedShotIds).toEqual([])
  })

  it("carries the shot index so a skipped shot does not renumber the rest", () => {
    // Numbering off the surviving entries would label shots 1 and 3 as
    // "01" and "02", detaching video names from the storyboard.
    const plan = planStoryboardVideoExpansion([
      source({ shotId: "s1", shotIndex: 0, imageNodeId: "image-1" }),
      source({ shotId: "s2", shotIndex: 1, imageNodeId: "image-2", hasGeneratedImage: false }),
      source({ shotId: "s3", shotIndex: 2, imageNodeId: "image-3" }),
    ])

    expect(plan.entries.map((entry) => entry.shotIndex)).toEqual([0, 2])
  })

  it("skips a shot whose image has not generated yet", () => {
    // Image-to-video needs a real frame, so a pending image cannot produce a
    // video node. Skipping is reported rather than silently dropped.
    const plan = planStoryboardVideoExpansion([
      source({ shotId: "ready", imageNodeId: "image-ready" }),
      source({ shotId: "pending", imageNodeId: "image-pending", hasGeneratedImage: false }),
    ])

    expect(plan.entries.map((entry) => entry.shotId)).toEqual(["ready"])
    expect(plan.skippedShotIds).toEqual(["pending"])
  })

  it("clamps a shot longer than the video ceiling and flags the adjustment", () => {
    const plan = planStoryboardVideoExpansion([source({ shotDurationSeconds: 40 })])

    expect(plan.entries[0]?.durationSeconds).toBe(VIDEO_DURATION_MAX_SECONDS)
    expect(plan.entries[0]?.durationAdjusted).toBe(true)
  })

  it("raises a shot shorter than the video floor and flags the adjustment", () => {
    const plan = planStoryboardVideoExpansion([source({ shotDurationSeconds: 2 })])

    expect(plan.entries[0]?.durationSeconds).toBe(VIDEO_DURATION_MIN_SECONDS)
    expect(plan.entries[0]?.durationAdjusted).toBe(true)
  })

  it("updates an existing video node instead of creating a second one", () => {
    const plan = planStoryboardVideoExpansion([
      source({ existingVideoNodeId: "video-1" }),
    ])

    expect(plan.entries[0]).toMatchObject({
      action: "update",
      videoNodeId: "video-1",
    })
  })

  it("keeps a manually edited prompt when re-expanding", () => {
    // Re-running the chain must not overwrite the user's own wording, the same
    // rule the script-to-image expansion already follows.
    const plan = planStoryboardVideoExpansion([
      source({
        existingVideoNodeId: "video-1",
        existingPromptIsManual: true,
        existingPrompt: "我自己改过的提示词",
      }),
    ])

    expect(plan.entries[0]?.prompt).toBe("我自己改过的提示词")
  })

  it("refreshes a storyboard-authored prompt when the shot text changes", () => {
    const plan = planStoryboardVideoExpansion([
      source({
        prompt: "镜头：开场\n画面：城市黄昏",
        existingVideoNodeId: "video-1",
        existingPromptIsManual: false,
        existingPrompt: "镜头：开场\n画面：城市清晨",
      }),
    ])

    expect(plan.entries[0]?.prompt).toBe("镜头：开场\n画面：城市黄昏")
  })

  it("orders entries by shot index regardless of input order", () => {
    const plan = planStoryboardVideoExpansion([
      source({ shotId: "c", shotIndex: 2, imageNodeId: "image-c" }),
      source({ shotId: "a", shotIndex: 0, imageNodeId: "image-a" }),
      source({ shotId: "b", shotIndex: 1, imageNodeId: "image-b" }),
    ])

    expect(plan.entries.map((entry) => entry.shotId)).toEqual(["a", "b", "c"])
  })
})
