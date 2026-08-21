import { afterEach, describe, expect, it, vi } from "vitest"

import { clearProviderConfig, setProviderConfig } from "@/lib/server/provider-config"

import { POST } from "./route"

afterEach(() => {
  clearProviderConfig()
  vi.restoreAllMocks()
})

describe("video generation route", () => {
  it("uses server-held credentials when the browser sends only public job input", async () => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "doubao-seedance-2-0-260128",
      secret: "server-video-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({ id: "task-1", status: "created" })
    )

    const response = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "镜头缓慢推进" }),
    }))

    expect(response.status).toBe(200)
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(url).toBe("https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks")
    expect(init?.headers).toMatchObject({ Authorization: "Bearer server-video-secret" })
  })

  it("rejects cross-origin and text/plain requests before calling the provider", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const crossOrigin = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://attacker.example" },
      body: JSON.stringify({ action: "create", prompt: "charge the victim" }),
    }))
    const textPlain = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ action: "create", prompt: "charge the victim" }),
    }))

    expect(crossOrigin.status).toBe(403)
    expect(textPlain.status).toBe(415)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("rejects empty paid-generation prompts before calling a provider", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const response = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "   " }),
    }))
    expect(response.status).toBe(400)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("never returns an upstream body or secret", async () => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "doubao-seedance-2-0-260128",
      secret: "server-video-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({ error: "server-video-secret echoed by upstream" }, { status: 401 })
    )

    const response = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "镜头缓慢推进" }),
    }))
    const serialized = JSON.stringify(await response.json())

    expect(response.status).toBe(500)
    expect(serialized).not.toContain("server-video-secret")
    expect(serialized).not.toContain("echoed by upstream")
  })

  it("strips raw upstream data from successful task responses", async () => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "doubao-seedance-2-0-260128",
      secret: "server-video-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        id: "task-public",
        status: "created",
        diagnostic: "server-video-secret echoed by upstream",
      })
    )

    const response = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "镜头缓慢推进" }),
    }))
    const payload = await response.json()
    const serialized = JSON.stringify(payload)

    expect(response.status).toBe(200)
    expect(payload.task).toEqual({ taskId: "task-public", status: "created" })
    expect(serialized).not.toContain("diagnostic")
    expect(serialized).not.toContain("server-video-secret")
  })

  it("creates a Veo 3.1 long-running task through Vertex Express", async () => {
    setProviderConfig("video", {
      protocol: "vertex-express",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "veo-3.1-generate-001",
      secret: "vertex-video-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({
      name: "publishers/google/models/veo-3.1-generate-001/operations/op-1",
      done: false,
    }))

    const response = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "镜头缓慢推进", durationSeconds: 8, resolution: "1080p" }),
    }))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ task: { taskId: expect.stringContaining("operations/op-1"), status: "created" } })
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(url).toBe("https://aiplatform.googleapis.com/v1/publishers/google/models/veo-3.1-generate-001:predictLongRunning")
    expect(init?.headers).toMatchObject({ "x-goog-api-key": "vertex-video-secret" })
    expect(JSON.parse(String(init?.body))).toMatchObject({
      instances: [{ prompt: "镜头缓慢推进" }],
      parameters: { durationSeconds: 8, resolution: "1080p" },
    })
  })

  it("normalizes unsupported Veo duration and resolution values", async () => {
    setProviderConfig("video", {
      protocol: "vertex-express",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "veo-3.1-generate-001",
      secret: "vertex-video-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({
      name: "publishers/google/models/veo-3.1-generate-001/operations/op-normalized",
      done: false,
    }))

    const response = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "测试", durationSeconds: 15, resolution: "4K" }),
    }))
    expect(response.status).toBe(200)
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(JSON.parse(String(init?.body))).toMatchObject({
      parameters: { durationSeconds: 8, resolution: "1080p" },
    })
  })

  it("creates a MiniMax task through its dedicated server-held connection", async () => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://api.minimax.io/v1",
      model: "MiniMax-Hailuo-2.3",
      secret: "minimax-video-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ task_id: "mini-task-1" }))

    const response = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "镜头缓慢推进" }),
    }))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ provider: { id: "minimax" }, task: { taskId: "mini-task-1" } })
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(url).toBe("https://api.minimax.io/v1/video_generation")
    expect(init?.headers).toMatchObject({ Authorization: "Bearer minimax-video-secret" })
  })

  it("creates a Wan task through its dedicated DashScope connection", async () => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://dashscope.aliyuncs.com/api/v1",
      model: "wan2.7-t2v-2026-06-12",
      secret: "wan-video-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ output: { task_id: "wan-task-1" } }))

    const response = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "镜头缓慢推进" }),
    }))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ provider: { id: "dashscope-wan" }, task: { taskId: "wan-task-1" } })
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(url).toBe("https://dashscope.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis")
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer wan-video-secret",
      "X-DashScope-Async": "enable",
    })
  })

  it.each([
    {
      label: "MiniMax",
      baseUrl: "https://api.minimax.io/v1",
      model: "MiniMax-Hailuo-2.3",
      upstream: { task_id: "server-video-secret" },
    },
    {
      label: "Wan",
      baseUrl: "https://dashscope.aliyuncs.com/api/v1",
      model: "wan2.7-t2v-2026-06-12",
      upstream: { output: { task_id: "server-video-secret" } },
    },
  ])("never exposes a server secret echoed through $label public task fields", async ({ baseUrl, model, upstream }) => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl,
      model,
      secret: "server-video-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(upstream))

    const response = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "安全测试" }),
    }))
    const serialized = JSON.stringify(await response.json())

    expect(response.status).toBe(500)
    expect(serialized).not.toContain("server-video-secret")
  })

  it.each([
    { configuredSecret: " server-video-secret ", echoed: "server-video-secret" },
    { configuredSecret: "server-video/secret", echoed: "server-video%2fsecret" },
    { configuredSecret: "server-video/secret", echoed: "server-video%252Fsecret" },
  ])("normalizes protected secrets before filtering public fields", async ({ configuredSecret, echoed }) => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://api.minimax.io/v1",
      model: "MiniMax-Hailuo-2.3",
      secret: configuredSecret,
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ task_id: echoed }))
    const response = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "安全测试" }),
    }))
    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toContain("server-video")
  })

  it("rejects browser attempts to force a provider adapter", async () => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://unknown.example/v1",
      model: "vendor-private-video-model",
      secret: "server-video-secret",
    })
    const fetchSpy = vi.spyOn(globalThis, "fetch")

    const response = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "安全测试", provider: "ark-seedance" }),
    }))

    expect(response.status).toBe(400)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("polls an existing task with the server connection that created it", async () => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "doubao-seedance-2-0-260128",
      secret: "ark-original-secret",
    })
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ id: "provider-switch-task", status: "created" }))
      .mockResolvedValueOnce(Response.json({ id: "provider-switch-task", status: "running" }))
    await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", prompt: "创建任务" }),
    }))
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://api.minimax.io/v1",
      model: "MiniMax-Hailuo-2.3",
      secret: "new-provider-secret",
    })

    const pollResponse = await POST(new Request("http://localhost/api/videos/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "poll", taskId: "provider-switch-task", videoModel: "MiniMax-Hailuo-2.3" }),
    }))

    expect(pollResponse.status).toBe(200)
    expect(fetchSpy.mock.calls[1][0]).toBe("https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks/provider-switch-task")
    expect(fetchSpy.mock.calls[1][1]?.headers).toMatchObject({ Authorization: "Bearer ark-original-secret" })
  })
})
