import { describe, expect, it } from "vitest"

import { describeRequestScale } from "./request-scale"

describe("image request scale", () => {
  it("says how many images, at what size and quality", () => {
    const scale = describeRequestScale({
      mode: "image",
      count: 4,
      resolution: "2K",
      quality: "high",
    })
    expect(scale.summary).toBe("4 张 · 2K · 高质量")
  })

  it("counts a multi-image run as that many provider calls", () => {
    // The run loops and awaits one call per image; four images is four
    // separate requests, which is what actually trips a rate limit.
    expect(describeRequestScale({ mode: "image", count: 4 }).requestCount).toBe(4)
    expect(describeRequestScale({ mode: "image", count: 1 }).requestCount).toBe(1)
  })

  it("warns once a run stops being a single request", () => {
    expect(describeRequestScale({ mode: "image", count: 1 }).notice).toBeUndefined()
    expect(describeRequestScale({ mode: "image", count: 2 }).notice).toContain("2 次")
    expect(describeRequestScale({ mode: "image", count: 4 }).notice).toContain("4 倍")
  })

  it("mentions references only when some are attached", () => {
    expect(describeRequestScale({ mode: "image", count: 1 }).summary).not.toContain("参考图")
    expect(
      describeRequestScale({ mode: "image", count: 1, referenceCount: 3 }).summary
    ).toContain("3 张参考图")
  })

  it("never claims a price", () => {
    // Per-provider rates would go stale; a precise-looking wrong number is
    // worse than none. Scale is knowable from the settings alone.
    const scale = describeRequestScale({
      mode: "image",
      count: 4,
      resolution: "4K",
      quality: "high",
      referenceCount: 2,
    })
    const text = `${scale.summary} ${scale.notice ?? ""}`
    expect(text).not.toMatch(/[$¥€]|元|美元|credit/i)
  })

  it("treats a missing or nonsensical count as a single image", () => {
    expect(describeRequestScale({ mode: "image" }).requestCount).toBe(1)
    expect(describeRequestScale({ mode: "image", count: 0 }).requestCount).toBe(1)
    expect(describeRequestScale({ mode: "image", count: -3 }).requestCount).toBe(1)
  })

  it("ignores a negative reference count rather than printing it", () => {
    expect(describeRequestScale({ mode: "image", referenceCount: -2 }).summary).not.toContain(
      "参考图"
    )
  })
})

describe("video request scale", () => {
  it("says the length and size of the one clip", () => {
    const scale = describeRequestScale({
      mode: "video",
      durationSeconds: 8,
      resolution: "1080p",
    })
    expect(scale.summary).toBe("1 段 8 秒 · 1080p")
    expect(scale.requestCount).toBe(1)
  })

  it("stays a single request however long the clip is", () => {
    expect(describeRequestScale({ mode: "video", durationSeconds: 15 }).requestCount).toBe(1)
  })

  it("flags a long clip so it is not submitted twice", () => {
    expect(describeRequestScale({ mode: "video", durationSeconds: 6 }).notice).toBeUndefined()
    expect(describeRequestScale({ mode: "video", durationSeconds: 15 }).notice).toContain("15 秒")
  })

  it("counts attached references", () => {
    expect(
      describeRequestScale({ mode: "video", durationSeconds: 5, referenceCount: 2 }).summary
    ).toContain("2 张参考图")
  })

  it("still describes a clip whose duration is unknown", () => {
    expect(describeRequestScale({ mode: "video" }).summary).toBe("1 段视频")
  })
})
