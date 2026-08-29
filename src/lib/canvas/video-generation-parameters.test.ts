import { describe, expect, it } from "vitest"

import { resolveVideoGenerationParameters } from "./video-generation-parameters"

const fallback = {
  prompt: "面板里当前的提示词",
  modelId: "veo-3.1-fast",
  durationSeconds: 8,
  resolution: "720p",
} as const

describe("video generation parameters", () => {
  it("takes every parameter from the panel for a fresh run", () => {
    const resolved = resolveVideoGenerationParameters({
      isResumableTask: false,
      meta: {
        prompt: "上一轮的提示词",
        resolvedPrompt: "上一轮解析后的提示词",
        modelId: "veo-2.0",
        durationSeconds: 15,
        resolution: "1080p",
      },
      fallback,
    })

    expect(resolved).toEqual({
      prompt: "面板里当前的提示词",
      modelId: "veo-3.1-fast",
      durationSeconds: 8,
      resolution: "720p",
    })
  })

  it("replays the accepted task's own parameters when resuming", () => {
    const resolved = resolveVideoGenerationParameters({
      isResumableTask: true,
      meta: {
        prompt: "上一轮的提示词",
        resolvedPrompt: "上一轮解析后的提示词",
        modelId: "veo-2.0",
        durationSeconds: 15,
        resolution: "1080p",
      },
      fallback,
    })

    expect(resolved).toEqual({
      prompt: "上一轮解析后的提示词",
      modelId: "veo-2.0",
      durationSeconds: 15,
      resolution: "1080p",
    })
  })

  it("prefers the resolved prompt over the raw prompt when resuming", () => {
    const resolved = resolveVideoGenerationParameters({
      isResumableTask: true,
      meta: { prompt: "原始", resolvedPrompt: "解析后" },
      fallback,
    })

    expect(resolved.prompt).toBe("解析后")
  })

  it("falls back to the raw prompt when a resumed task recorded no resolved prompt", () => {
    const resolved = resolveVideoGenerationParameters({
      isResumableTask: true,
      meta: { prompt: "原始" },
      fallback,
    })

    expect(resolved.prompt).toBe("原始")
  })

  it("falls back to the panel prompt when a resumed task recorded neither prompt", () => {
    const resolved = resolveVideoGenerationParameters({
      isResumableTask: true,
      meta: {},
      fallback,
    })

    expect(resolved.prompt).toBe("面板里当前的提示词")
  })

  // Each parameter falls back on its own: a task that recorded a model but no
  // duration must not drag the panel's model along with the panel's duration.
  it("falls back per parameter rather than all or nothing", () => {
    const resolved = resolveVideoGenerationParameters({
      isResumableTask: true,
      meta: { modelId: "veo-2.0" },
      fallback,
    })

    expect(resolved).toEqual({
      prompt: "面板里当前的提示词",
      modelId: "veo-2.0",
      durationSeconds: 8,
      resolution: "720p",
    })
  })

  it("ignores recorded values of the wrong type", () => {
    const resolved = resolveVideoGenerationParameters({
      isResumableTask: true,
      meta: {
        prompt: 42,
        resolvedPrompt: null,
        durationSeconds: "15",
        resolution: "8K",
      },
      fallback,
    })

    expect(resolved).toEqual({
      prompt: "面板里当前的提示词",
      modelId: "veo-3.1-fast",
      durationSeconds: 8,
      resolution: "720p",
    })
  })

  it("accepts every supported resolution from a resumed task", () => {
    for (const resolution of ["480p", "720p", "1080p", "4K"] as const) {
      const resolved = resolveVideoGenerationParameters({
        isResumableTask: true,
        meta: { resolution },
        fallback,
      })

      expect(resolved.resolution).toBe(resolution)
    }
  })

  // resolveNodeModelId trims and treats a blank recorded model as absent, so a
  // resumed task with a whitespace model still reaches a real provider.
  it("keeps the panel model when a resumed task recorded a blank one", () => {
    const resolved = resolveVideoGenerationParameters({
      isResumableTask: true,
      meta: { modelId: "   " },
      fallback,
    })

    expect(resolved.modelId).toBe("veo-3.1-fast")
  })

  it("does not mutate the recorded meta", () => {
    const meta = { modelId: "veo-2.0", durationSeconds: 15 }
    const snapshot = { ...meta }

    resolveVideoGenerationParameters({ isResumableTask: true, meta, fallback })

    expect(meta).toEqual(snapshot)
  })
})
