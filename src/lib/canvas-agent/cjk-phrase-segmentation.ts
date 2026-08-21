const PROTECTED_PHRASES = [
  "上海城市天际线",
  "上海中心大厦",
  "环球金融中心",
  "标志性建筑群",
  "标志性建筑",
  "城市天际线",
  "陆家嘴金融区",
  "低机位拍摄",
  "Golden Hour",
  "广角镜头",
  "黄金时刻",
  "自然光照",
  "清晰锐利",
  "摩天大楼",
  "玻璃幕墙",
  "白色水花",
  "橙金",
  "留下一道",
  "摄影图",
] as const

const protectedPhraseSet = new Set<string>(PROTECTED_PHRASES)
const protectedPhrasePattern = new RegExp(`(${PROTECTED_PHRASES.join("|")})`, "gu")
const wordSegmenter = new Intl.Segmenter("zh-CN", { granularity: "word" })

export type CanvasAgentTextSegment = {
  readonly text: string
  readonly atomic: boolean
}

export function segmentCanvasAgentText(text: string): readonly CanvasAgentTextSegment[] {
  return text.split(protectedPhrasePattern).flatMap((part) => {
    if (!part) return []
    if (protectedPhraseSet.has(part)) return [{ text: part, atomic: true }]
    return [...wordSegmenter.segment(part)].map((segment) => ({
      text: segment.segment,
      atomic: Boolean(segment.isWordLike),
    }))
  })
}
