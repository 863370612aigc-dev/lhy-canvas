import { afterEach, describe, expect, it, vi } from "vitest"

import { wanVideoProvider } from "./wan"

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

describe("Alibaba Wan provider", () => {
  it("creates an async DashScope task with the required headers and sections", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ output: { task_id: "wan-task-1" } }))

    const task = await wanVideoProvider.createTask?.({
      videoBaseUrl: "https://dashscope.aliyuncs.com/api/v1",
      videoApiKey: "wan-secret",
      videoModel: "wan2.7-t2v-2026-06-12",
      prompt: "slow camera move",
      durationSeconds: 5,
      resolution: "720p",
    })

    expect(task).toMatchObject({ taskId: "wan-task-1", status: "created" })
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(url).toBe("https://dashscope.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis")
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer wan-secret",
      "X-DashScope-Async": "enable",
    })
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: "wan2.7-t2v-2026-06-12",
      input: { prompt: "slow camera move" },
      parameters: { duration: 5, resolution: "720P", ratio: "16:9" },
    })
  })

  it("polls the task and returns output.video_url when succeeded", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({
      output: { task_status: "SUCCEEDED", video_url: "https://cdn.example/wan.mp4" },
    }))

    const result = await wanVideoProvider.pollTask?.({
      taskId: "wan-task-1",
      videoBaseUrl: "https://dashscope.aliyuncs.com/api/v1",
      videoApiKey: "wan-secret",
      videoModel: "wan2.7-t2v-2026-06-12",
    })

    expect(result).toMatchObject({ src: "https://cdn.example/wan.mp4", status: "succeeded" })
    expect(vi.mocked(globalThis.fetch).mock.calls[0][0]).toBe(
      "https://dashscope.aliyuncs.com/api/v1/tasks/wan-task-1",
    )
  })

  it("uses the Wan 2.7 first-frame media contract for image-to-video", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ output: { task_id: "wan-i2v-1" } }))

    await wanVideoProvider.createTask?.({
      videoBaseUrl: "https://dashscope.aliyuncs.com/api/v1",
      videoApiKey: "wan-secret",
      videoModel: "wan2.7-i2v-2026-04-25",
      prompt: "让人物转身",
      sourceImageSrc: "data:image/png;base64,aW1hZ2U=",
      durationSeconds: 5,
      resolution: "1080p",
    })

    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    const payload = JSON.parse(String(init?.body))
    expect(payload.input).toEqual({
      prompt: "让人物转身",
      media: [{ type: "first_frame", url: "data:image/png;base64,aW1hZ2U=" }],
    })
    expect(payload.parameters).toEqual({ duration: 5, resolution: "1080P" })
  })
})
