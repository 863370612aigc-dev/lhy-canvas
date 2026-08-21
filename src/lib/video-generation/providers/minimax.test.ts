import { afterEach, describe, expect, it, vi } from "vitest"

import { minimaxVideoProvider } from "./minimax"

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

describe("MiniMax Hailuo provider", () => {
  it("creates a task through the official video_generation endpoint", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ task_id: "mini-task-1" }))

    const task = await minimaxVideoProvider.createTask?.({
      videoBaseUrl: "https://api.minimax.io/v1",
      videoApiKey: "mini-secret",
      videoModel: "MiniMax-Hailuo-2.3",
      prompt: "slow camera move",
      durationSeconds: 6,
      resolution: "1080p",
    })

    expect(task).toMatchObject({ taskId: "mini-task-1", status: "created" })
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(url).toBe("https://api.minimax.io/v1/video_generation")
    expect(init?.headers).toMatchObject({ Authorization: "Bearer mini-secret" })
    expect(JSON.parse(String(init?.body))).toEqual({
      model: "MiniMax-Hailuo-2.3",
      prompt: "slow camera move",
      duration: 6,
      resolution: "1080P",
    })
  })

  it("polls and retrieves the completed file download URL", async () => {
    globalThis.fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ status: "Success", file_id: "file-1" }))
      .mockResolvedValueOnce(Response.json({ file: { download_url: "https://cdn.example/mini.mp4" } }))

    const result = await minimaxVideoProvider.pollTask?.({
      taskId: "mini-task-1",
      videoBaseUrl: "https://api.minimax.io/v1",
      videoApiKey: "mini-secret",
      videoModel: "MiniMax-Hailuo-2.3",
    })

    expect(result).toMatchObject({ src: "https://cdn.example/mini.mp4", status: "succeeded" })
    expect(vi.mocked(globalThis.fetch).mock.calls.map(([url]) => url)).toEqual([
      "https://api.minimax.io/v1/query/video_generation?task_id=mini-task-1",
      "https://api.minimax.io/v1/files/retrieve?file_id=file-1",
    ])
  })
})
