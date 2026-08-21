import { describe, expect, it } from "vitest"

import {
  buildStoryboardShotPrompt,
  compileStoryboardContent,
  createStoryboardShotsFromText,
  parseStoryboardShots,
} from "./storyboard"

describe("storyboard data contract", () => {
  it("turns one Chinese sentence stream into ordered shots", () => {
    const shots = createStoryboardShotsFromText(
      "清晨，女孩推开阁楼的窗。阳光照亮桌上的旧地图！她拿起地图跑下楼。",
      { createId: (index) => `shot-${index + 1}` }
    )

    expect(shots).toHaveLength(3)
    expect(shots.map((shot) => shot.id)).toEqual(["shot-1", "shot-2", "shot-3"])
    expect(shots[0]).toMatchObject({
      visual: "清晨，女孩推开阁楼的窗。",
      durationSeconds: 5,
    })
  })

  it("accepts visual, dialogue and duration columns", () => {
    const shots = createStoryboardShotsFromText(
      "镜头沿河面推进 | 今天一定能找到答案 | 7秒\n特写女孩的眼睛 | 我看见了 | 3s",
      { createId: (index) => `shot-${index}` }
    )

    expect(shots).toEqual([
      {
        id: "shot-0",
        title: "镜头沿河面推进",
        visual: "镜头沿河面推进",
        dialogue: "今天一定能找到答案",
        durationSeconds: 7,
      },
      {
        id: "shot-1",
        title: "特写女孩的眼睛",
        visual: "特写女孩的眼睛",
        dialogue: "我看见了",
        durationSeconds: 3,
      },
    ])
  })

  it("preserves existing shot ids when a script is split again", () => {
    const first = createStoryboardShotsFromText("第一幕。第二幕。", {
      createId: (index) => `stable-${index}`,
    })
    const next = createStoryboardShotsFromText("新的第一幕。新的第二幕。第三幕。", {
      existingShots: first,
      createId: (index) => `new-${index}`,
    })

    expect(next.map((shot) => shot.id)).toEqual(["stable-0", "stable-1", "new-2"])
  })

  it("sanitizes malformed persisted rows and clamps duration", () => {
    expect(
      parseStoryboardShots([
        { id: " good ", title: " 远景 ", visual: " 山谷 ", durationSeconds: 120 },
        { id: "", visual: "discard" },
        null,
      ])
    ).toEqual([
      {
        id: "good",
        title: "远景",
        visual: "山谷",
        dialogue: "",
        durationSeconds: 60,
      },
    ])
  })

  it("builds a shot-specific prompt and a complete structured output", () => {
    const shot = {
      id: "shot-1",
      title: "河边发现",
      visual: "中景，女孩在芦苇旁发现发光石头",
      dialogue: "原来你在这里",
      durationSeconds: 6,
    }

    expect(buildStoryboardShotPrompt(shot)).toBe(
      "镜头：河边发现\n画面：中景，女孩在芦苇旁发现发光石头\n台词：原来你在这里"
    )
    expect(compileStoryboardContent([shot])).toContain("时长：6 秒")
  })
})
