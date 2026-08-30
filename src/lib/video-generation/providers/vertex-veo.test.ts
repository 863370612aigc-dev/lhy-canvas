import { afterEach, describe, expect, it, vi } from "vitest"

import { vertexVeoProvider } from "./vertex-veo"

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

const config = {
  videoBaseUrl: "https://aiplatform.googleapis.com",
  videoApiKey: "veo-secret",
  videoModel: "veo-3.1-generate-preview",
}

const operation =
  "projects/p/locations/global/publishers/google/models/veo-3.1-generate-preview/operations/op-1"

describe("Vertex Veo provider selection", () => {
  it("claims Vertex hosts and leaves other providers alone", () => {
    expect(vertexVeoProvider.canHandle({ ...config, prompt: "x" })).toBe(true)
    expect(
      vertexVeoProvider.canHandle({
        ...config,
        videoBaseUrl: "https://dashscope.aliyuncs.com/api/v1",
        prompt: "x",
      })
    ).toBe(false)
  })
})

describe("Vertex Veo task creation", () => {
  it("posts to the long-running predict endpoint with the key in a header", async () => {
    // The key belongs in x-goog-api-key, never in the URL, which is where it
    // would end up in logs and history.
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ name: operation }))

    const task = await vertexVeoProvider.createTask?.({ ...config, prompt: "缓慢推进的镜头" })

    expect(task).toMatchObject({ taskId: operation, status: "created" })
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(url).toBe(
      "https://aiplatform.googleapis.com/v1/publishers/google/models/veo-3.1-generate-preview:predictLongRunning"
    )
    expect(init?.headers).toMatchObject({ "x-goog-api-key": "veo-secret" })
    expect(String(url)).not.toContain("veo-secret")
  })

  it("snaps a requested duration to one the model actually offers", async () => {
    // Veo accepts 4, 6 or 8 seconds; sending 7 would be rejected upstream
    // after the request was already paid for.
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ name: operation }))

    await vertexVeoProvider.createTask?.({ ...config, prompt: "x", durationSeconds: 7 })

    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body))
    expect(body.parameters.durationSeconds).toBe(6)
  })

  it("defaults an unspecified duration rather than sending zero", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ name: operation }))

    await vertexVeoProvider.createTask?.({ ...config, prompt: "x" })

    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body))
    expect(body.parameters.durationSeconds).toBe(8)
  })

  it("offers only the two resolutions Veo supports", async () => {
    // A Response body reads once, so each call needs its own.
    globalThis.fetch = vi.fn(async () => Response.json({ name: operation }))

    for (const [requested, expected] of [
      ["1080p", "1080p"],
      ["4K", "1080p"],
      ["480p", "720p"],
      ["", "720p"],
    ] as const) {
      await vertexVeoProvider.createTask?.({ ...config, prompt: "x", resolution: requested })
      const calls = vi.mocked(globalThis.fetch).mock.calls
      const body = JSON.parse(String(calls[calls.length - 1][1]?.body))
      expect(body.parameters.resolution).toBe(expected)
    }
  })

  it("sends a data-url source image as inline bytes", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ name: operation }))

    await vertexVeoProvider.createTask?.({
      ...config,
      prompt: "x",
      sourceImageSrc: "data:image/png;base64,AAAA",
    })

    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body))
    expect(body.instances[0].image).toEqual({
      mimeType: "image/png",
      bytesBase64Encoded: "AAAA",
    })
  })

  it("refuses a request that is missing its configuration", async () => {
    globalThis.fetch = vi.fn()

    await expect(
      vertexVeoProvider.createTask?.({ ...config, videoApiKey: "", prompt: "x" })
    ).rejects.toThrow(/配置/)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("refuses a model name that is not a Veo model", async () => {
    globalThis.fetch = vi.fn()

    await expect(
      vertexVeoProvider.createTask?.({ ...config, videoModel: "gemini-2.5-flash", prompt: "x" })
    ).rejects.toThrow(/配置/)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("refuses an empty prompt before spending a request", async () => {
    globalThis.fetch = vi.fn()

    await expect(
      vertexVeoProvider.createTask?.({ ...config, prompt: "   " })
    ).rejects.toThrow(/提示词/)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("reports an upstream failure with its status", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response("{}", { status: 429 })
    )

    await expect(
      vertexVeoProvider.createTask?.({ ...config, prompt: "x" })
    ).rejects.toThrow(/429/)
  })

  it("fails loudly when the response carries no operation name", async () => {
    // Without a task id there is nothing to poll, and the run would be paid
    // for but unreachable.
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ ok: true }))

    await expect(
      vertexVeoProvider.createTask?.({ ...config, prompt: "x" })
    ).rejects.toThrow(/任务 ID/)
  })
})

describe("Vertex Veo polling", () => {
  it("keeps reporting running until the operation is done", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ name: operation, done: false }))

    const result = await vertexVeoProvider.pollTask?.({ ...config, prompt: "x", taskId: operation })

    expect(result).toMatchObject({ status: "running", taskId: operation })
  })

  it("returns an https video url once one appears", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      Response.json({
        name: operation,
        done: true,
        response: { videos: [{ uri: "https://example.test/clip.mp4" }] },
      })
    )

    const result = await vertexVeoProvider.pollTask?.({ ...config, prompt: "x", taskId: operation })

    expect(result).toMatchObject({ src: "https://example.test/clip.mp4", status: "succeeded" })
  })

  it("accepts inline video bytes as a data url", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      Response.json({
        name: operation,
        done: true,
        response: { videos: [{ bytesBase64Encoded: "QUJD" }] },
      })
    )

    const result = await vertexVeoProvider.pollTask?.({ ...config, prompt: "x", taskId: operation })

    expect(result).toMatchObject({ src: "data:video/mp4;base64,QUJD" })
  })

  it("raises the operation's own failure rather than polling forever", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      Response.json({ name: operation, error: { message: "quota" } })
    )

    await expect(
      vertexVeoProvider.pollTask?.({ ...config, prompt: "x", taskId: operation })
    ).rejects.toThrow(/失败/)
  })

  it("raises a completed operation that carried no video", async () => {
    // Silently returning running here would poll until the timeout and hide
    // the real outcome.
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ name: operation, done: true }))

    await expect(
      vertexVeoProvider.pollTask?.({ ...config, prompt: "x", taskId: operation })
    ).rejects.toThrow(/没有返回可读视频/)
  })

  it("rejects a task id that could reshape the request path", async () => {
    // The id is interpolated into the URL; anything unvetted could redirect
    // the call somewhere else on the host.
    globalThis.fetch = vi.fn()

    for (const taskId of ["../../secrets", "op with spaces", "no-operations-segment"]) {
      await expect(
        vertexVeoProvider.pollTask?.({ ...config, prompt: "x", taskId })
      ).rejects.toThrow(/任务 ID 无效/)
    }
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("reports a failed poll with its status", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response("{}", { status: 500 }))

    await expect(
      vertexVeoProvider.pollTask?.({ ...config, prompt: "x", taskId: operation })
    ).rejects.toThrow(/500/)
  })
})
