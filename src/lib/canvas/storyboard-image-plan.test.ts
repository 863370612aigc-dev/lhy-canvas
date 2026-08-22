import { describe, expect, it } from "vitest"

import {
  planStoryboardImageExpansion,
  type StoryboardImageSource,
} from "./storyboard-image-plan"

function source(overrides: Partial<StoryboardImageSource> = {}): StoryboardImageSource {
  return {
    shotId: "shot-1",
    shotIndex: 0,
    shotTitle: "开场",
    visual: "城市清晨",
    prompt: "镜头：开场\n画面：城市清晨",
    ...overrides,
  }
}

describe("storyboard image expansion plan", () => {
  it("creates one image entry per shot that has a visual", () => {
    const plan = planStoryboardImageExpansion([source()])

    expect(plan.entries).toEqual([
      {
        shotId: "shot-1",
        shotIndex: 0,
        action: "create",
        prompt: "镜头：开场\n画面：城市清晨",
        nodeName: "分镜 01 · 开场",
        needsConnection: true,
      },
    ])
  })

  it("leaves out a shot with no visual", () => {
    // A shot with only dialogue has nothing to render, so it produces no node.
    const plan = planStoryboardImageExpansion([
      source({ shotId: "with-visual" }),
      source({ shotId: "no-visual", shotIndex: 1, visual: "   " }),
    ])

    expect(plan.entries.map((entry) => entry.shotId)).toEqual(["with-visual"])
    expect(plan.skippedShotIds).toEqual(["no-visual"])
  })

  it("numbers surviving nodes by shot index, not by position", () => {
    const plan = planStoryboardImageExpansion([
      source({ shotId: "s1", shotIndex: 0, shotTitle: "开场" }),
      source({ shotId: "s2", shotIndex: 1, visual: "" }),
      source({ shotId: "s3", shotIndex: 2, shotTitle: "收尾" }),
    ])

    expect(plan.entries.map((entry) => entry.nodeName)).toEqual([
      "分镜 01 · 开场",
      "分镜 03 · 收尾",
    ])
  })

  it("updates an existing node for the same shot instead of duplicating it", () => {
    const plan = planStoryboardImageExpansion([
      source({ existingImageNodeId: "image-1" }),
    ])

    expect(plan.entries[0]).toMatchObject({
      action: "update",
      imageNodeId: "image-1",
    })
  })

  it("keeps a hand-edited prompt and refreshes a storyboard-authored one", () => {
    const plan = planStoryboardImageExpansion([
      source({
        shotId: "manual",
        prompt: "新的分镜文本",
        existingImageNodeId: "image-manual",
        existingPromptIsManual: true,
        existingPrompt: "我手写的提示词",
      }),
      source({
        shotId: "authored",
        shotIndex: 1,
        prompt: "新的分镜文本",
        existingImageNodeId: "image-authored",
        existingPromptIsManual: false,
        existingPrompt: "旧的分镜文本",
      }),
    ])

    expect(plan.entries[0]?.prompt).toBe("我手写的提示词")
    expect(plan.entries[1]?.prompt).toBe("新的分镜文本")
  })

  it("does not re-connect a node that is already wired to the script", () => {
    const plan = planStoryboardImageExpansion([
      source({ existingImageNodeId: "image-1", alreadyConnected: true }),
    ])

    expect(plan.entries[0]?.needsConnection).toBe(false)
  })

  it("orders entries by shot index regardless of input order", () => {
    const plan = planStoryboardImageExpansion([
      source({ shotId: "c", shotIndex: 2 }),
      source({ shotId: "a", shotIndex: 0 }),
      source({ shotId: "b", shotIndex: 1 }),
    ])

    expect(plan.entries.map((entry) => entry.shotId)).toEqual(["a", "b", "c"])
  })

  it("counts how many nodes the run would create", () => {
    const plan = planStoryboardImageExpansion([
      source({ shotId: "new" }),
      source({ shotId: "existing", shotIndex: 1, existingImageNodeId: "image-1" }),
    ])

    expect(plan.createdCount).toBe(1)
    expect(plan.entries).toHaveLength(2)
  })
})
