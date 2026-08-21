export const STORYBOARD_SCHEMA_VERSION = 1
export const MAX_STORYBOARD_SHOTS = 24

export type StoryboardShot = {
  id: string
  title: string
  visual: string
  dialogue: string
  durationSeconds: number
}

type StoryboardSplitOptions = {
  existingShots?: readonly StoryboardShot[]
  createId?: (index: number) => string
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function cleanText(value: unknown) {
  return typeof value === "string" ? value.trim() : ""
}

function clampDuration(value: unknown) {
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""))
  return Number.isFinite(parsed) ? Math.max(1, Math.min(60, Math.round(parsed))) : 5
}

function defaultShotId(index: number) {
  return globalThis.crypto?.randomUUID?.() ?? `storyboard-shot-${Date.now()}-${index}`
}

function splitSentenceStream(text: string) {
  return text.match(/[^。！？!?]+[。！？!?]?/g)?.map((part) => part.trim()).filter(Boolean) ?? []
}

function splitScriptSegments(text: string) {
  const normalized = text.replace(/\r\n?/g, "\n").trim()
  if (!normalized) return []
  const blocks = normalized
    .split(/\n\s*\n|\n/)
    .map((block) => block.trim())
    .filter(Boolean)
  if (blocks.length > 1 || blocks.some((block) => block.includes("|"))) return blocks
  return splitSentenceStream(blocks[0])
}

function titleFromVisual(visual: string, index: number) {
  const compact = visual
    .replace(/^[\s#*\-\d.、]+/, "")
    .replace(/[。！？!?]+$/g, "")
    .trim()
  return compact.slice(0, 18) || `镜头 ${String(index + 1).padStart(2, "0")}`
}

function parseSegment(segment: string, index: number, id: string): StoryboardShot {
  const columns = segment.split("|").map((column) => column.trim())
  const visual = columns[0] || segment.trim()
  const dialogue = columns[1] ?? ""
  const durationMatch = (columns[2] ?? "").match(/\d+(?:\.\d+)?/)
  return {
    id,
    title: titleFromVisual(visual, index),
    visual,
    dialogue,
    durationSeconds: clampDuration(durationMatch?.[0]),
  }
}

export function createStoryboardShotsFromText(
  text: string,
  options: StoryboardSplitOptions = {}
): StoryboardShot[] {
  const segments = splitScriptSegments(text).slice(0, MAX_STORYBOARD_SHOTS)
  const createId = options.createId ?? defaultShotId
  return segments.map((segment, index) =>
    parseSegment(segment, index, options.existingShots?.[index]?.id ?? createId(index))
  )
}

export function parseStoryboardShots(value: unknown): StoryboardShot[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  return value.slice(0, MAX_STORYBOARD_SHOTS).flatMap((candidate) => {
    const record = asRecord(candidate)
    const id = cleanText(record?.id)
    const visual = cleanText(record?.visual)
    if (!record || !id || seen.has(id)) return []
    seen.add(id)
    return [{
      id,
      title: cleanText(record.title) || titleFromVisual(visual, seen.size - 1),
      visual,
      dialogue: cleanText(record.dialogue),
      durationSeconds: clampDuration(record.durationSeconds),
    }]
  })
}

export function buildStoryboardShotPrompt(shot: StoryboardShot) {
  return [
    `镜头：${shot.title}`,
    `画面：${shot.visual}`,
    shot.dialogue ? `台词：${shot.dialogue}` : "",
  ].filter(Boolean).join("\n")
}

export function compileStoryboardContent(shots: readonly StoryboardShot[]) {
  return shots.map((shot, index) => [
    `镜头 ${String(index + 1).padStart(2, "0")} · ${shot.title}`,
    `画面：${shot.visual}`,
    shot.dialogue ? `台词：${shot.dialogue}` : "",
    `时长：${shot.durationSeconds} 秒`,
  ].filter(Boolean).join("\n")).join("\n\n")
}
