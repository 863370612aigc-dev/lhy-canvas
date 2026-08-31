import type { ImageQuality, ImageResolution } from "./image-generation-settings"

export type ImageRequestScaleInput = {
  readonly mode: "image"
  /** How many images this run asks for. */
  readonly count?: number
  readonly resolution?: ImageResolution
  readonly quality?: ImageQuality
  /** Reference images sent with the request, linked and uploaded together. */
  readonly referenceCount?: number
}

export type VideoRequestScaleInput = {
  readonly mode: "video"
  readonly durationSeconds?: number
  readonly resolution?: string
  readonly referenceCount?: number
}

export type RequestScale = {
  /** One line describing what pressing generate will actually ask for. */
  readonly summary: string
  /** How many separate provider calls the run makes. */
  readonly requestCount: number
  /** Set when the run is materially heavier than a single default request. */
  readonly notice?: string
}

/** A run at or beyond this many images is worth calling out before it starts. */
const MULTI_REQUEST_THRESHOLD = 2
/** Beyond this, a single video is long enough to be worth flagging. */
const LONG_VIDEO_SECONDS = 10

const QUALITY_LABELS: Record<ImageQuality, string> = {
  low: "低质量",
  standard: "标准",
  high: "高质量",
}

/**
 * What a generation is about to ask for, in the user's own terms.
 *
 * Deliberately not a price. Per-provider rates would have to be kept current
 * for every connection the user configures, and a stale number that looks
 * precise is worse than no number: it invites decisions it cannot support.
 * Scale is knowable from the settings alone and never goes out of date.
 *
 * The count is the part worth surfacing. A run of four images is four separate
 * provider calls made one after another, not one call returning four results —
 * so it costs four times as much, takes four times as long, and is what
 * actually trips a rate limit. Nothing in the panel said so before.
 */
export function describeRequestScale(
  input: ImageRequestScaleInput | VideoRequestScaleInput
): RequestScale {
  const referenceCount = Math.max(0, Math.trunc(input.referenceCount ?? 0))
  const referencePart = referenceCount > 0 ? `${referenceCount} 张参考图` : ""

  if (input.mode === "video") {
    const seconds = Math.max(0, Math.round(input.durationSeconds ?? 0))
    const parts = [
      seconds > 0 ? `1 段 ${seconds} 秒` : "1 段视频",
      input.resolution,
      referencePart,
    ].filter(Boolean)

    return {
      summary: parts.join(" · "),
      requestCount: 1,
      notice:
        seconds > LONG_VIDEO_SECONDS
          ? `${seconds} 秒视频生成较慢，请勿重复提交`
          : undefined,
    }
  }

  const count = Math.max(1, Math.trunc(input.count ?? 1))
  const parts = [
    `${count} 张`,
    input.resolution,
    input.quality ? QUALITY_LABELS[input.quality] : "",
    referencePart,
  ].filter(Boolean)

  return {
    summary: parts.join(" · "),
    requestCount: count,
    notice:
      count >= MULTI_REQUEST_THRESHOLD
        ? `将连续发起 ${count} 次生成请求，用量与耗时按 ${count} 倍计`
        : undefined,
  }
}
