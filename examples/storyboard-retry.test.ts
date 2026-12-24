import { expect, it } from "vitest"

import { buildStoryboardShotPrompt, createStoryboardShotsFromText } from "../src/lib/canvas/storyboard"
import { storyboardNodeLabel } from "../src/lib/canvas/storyboard-expansion-rules"
import { planStoryboardImageExpansion } from "../src/lib/canvas/storyboard-image-plan"
import { planStoryboardVideoExpansion } from "../src/lib/canvas/storyboard-video-plan"

// Local planning only. No editor, provider, account, or media files are needed.
const shots = createStoryboardShotsFromText(
  ["雾中的桥 | | 5秒", "小船穿过桥洞 | | 6秒", "岸边的灯亮了 | 到家了 | 8秒"].join("\n"),
  { createId: (index) => "s" + (index + 1) },
)
const images = planStoryboardImageExpansion(
  shots.map((shot, shotIndex) => ({
    shotId: shot.id,
    shotIndex,
    shotTitle: shot.title,
    visual: shot.visual,
    prompt: buildStoryboardShotPrompt(shot),
  })),
)

function planVideos(ready: ReadonlySet<string>, existing: ReadonlyMap<string, string>) {
  // Images can finish out of order. Match on id and retain the script's shot index.
  return planStoryboardVideoExpansion([...images.entries].reverse().map((entry) => {
    const shot = shots[entry.shotIndex]
    return {
      shotId: entry.shotId,
      shotIndex: entry.shotIndex,
      shotTitle: shot.title,
      prompt: entry.prompt,
      shotDurationSeconds: shot.durationSeconds,
      imageNodeId: "image-" + entry.shotId,
      hasGeneratedImage: ready.has(entry.shotId),
      existingVideoNodeId: existing.get(entry.shotId),
      existingPromptIsManual: existing.has(entry.shotId) && entry.shotId === "s3",
      existingPrompt: entry.shotId === "s3" ? "只慢推到岸边的灯" : undefined,
    }
  }))
}

it("keeps shot 03 when 02 is pending, then creates only 02 and retains the edited video prompt", () => {
  const first = planVideos(new Set(["s1", "s3"]), new Map())
  expect(first.skippedShotIds).toEqual(["s2"])
  expect(first.entries.map((item) =>
    storyboardNodeLabel("分镜视频", item.shotIndex, item.shotTitle)
  )).toEqual(["分镜视频 01 · 雾中的桥", "分镜视频 03 · 岸边的灯亮了"])

  const existing = new Map(first.entries.map((item) => [item.shotId, "video-" + item.shotId]))
  const retry = planVideos(new Set(["s1", "s2", "s3"]), existing)
  expect(retry.skippedShotIds).toEqual([])
  expect(retry.entries).toMatchObject([
    { shotId: "s1", action: "update", videoNodeId: "video-s1", durationSeconds: 5 },
    { shotId: "s2", action: "create", imageNodeId: "image-s2", durationSeconds: 6 },
    { shotId: "s3", action: "update", videoNodeId: "video-s3", prompt: "只慢推到岸边的灯", durationSeconds: 8 },
  ])
})
