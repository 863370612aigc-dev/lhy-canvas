export type BulkExportKind = "image" | "video"

export type BulkExportCandidate = {
  readonly nodeId: string
  /** Null when the selected shape holds no exportable media at all. */
  readonly kind: BulkExportKind | null
  /** False while the node is still a placeholder or its generation failed. */
  readonly ready: boolean
  /** Page coordinates, used to put the files in the order the user sees. */
  readonly x?: number
  readonly y?: number
  /** The prompt or node title, used to name the file. */
  readonly label?: string
  readonly mimeType?: string
  /** Best known size in bytes; used only to refuse an impossible archive. */
  readonly bytes?: number
}

export type BulkExportSkipReason = "not-media" | "not-ready"

export type BulkExportSkip = {
  readonly nodeId: string
  readonly reason: BulkExportSkipReason
}

export type BulkExportFile = {
  readonly nodeId: string
  readonly name: string
  readonly kind: BulkExportKind
}

export type BulkExportBlock = {
  readonly reason: "too-many" | "too-large"
  readonly message: string
}

export type BulkExportPlan = {
  readonly files: readonly BulkExportFile[]
  readonly skipped: readonly BulkExportSkip[]
  readonly archiveName: string
  /** Non-null when the export must not start at all. */
  readonly blocked: BulkExportBlock | null
  /** One line for the bar: what will happen if the user presses the button. */
  readonly summary: string
}

/**
 * Caps on what one archive may hold.
 *
 * The zip is built in the browser, so every file is in memory at once.
 * Refusing an impossible job up front is kinder than starting one that kills
 * the tab halfway through and loses the user their place on the canvas.
 */
export const BULK_EXPORT_MAX_FILES = 60
export const BULK_EXPORT_MAX_BYTES = 1_500_000_000

/**
 * How far apart two nodes' tops may be and still count as one row.
 *
 * Nodes dragged into a row are never pixel-aligned, so sorting strictly by `y`
 * would zig-zag between rows and produce a file order that matches nothing the
 * user can see.
 */
export const BULK_EXPORT_ROW_TOLERANCE = 64

const SKIP_LABELS: Record<BulkExportSkipReason, string> = {
  "not-media": "不是图片或视频",
  "not-ready": "还没有生成结果",
}

const KIND_LABELS: Record<BulkExportKind, string> = {
  image: "图片",
  video: "视频",
}

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
}

function extensionFor(kind: BulkExportKind, mimeType?: string) {
  const normalized = mimeType?.split(";")[0]?.trim().toLowerCase() ?? ""
  const known = EXTENSION_BY_MIME[normalized]
  if (known) return known
  const guessed = normalized.split("/")[1]
  if (guessed && /^[a-z0-9]{2,5}$/.test(guessed)) return guessed
  return kind === "video" ? "mp4" : "png"
}

/**
 * Turn a prompt into something a file system will accept.
 *
 * The Windows-reserved characters become a dash rather than disappearing, so
 * two prompts that differ only in punctuation do not collapse into one name.
 * Control and formatting characters — which a pasted prompt can carry
 * invisibly — are dropped outright. The length cap counts code points, not
 * UTF-16 units, so it cannot cut an emoji in half and leave a lone surrogate
 * in a file name.
 */
export function toExportFileStem(label: string | undefined, kind: BulkExportKind): string {
  const cleaned = (label ?? "")
    .replace(/\p{C}+/gu, " ")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[.\-\s]+|[.\-\s]+$/g, "")
    .trim()
  if (!cleaned) return KIND_LABELS[kind]
  return [...cleaned].slice(0, 40).join("").trim() || KIND_LABELS[kind]
}

/**
 * Reading order: down the canvas, then across each row.
 *
 * Selection order is whatever the user's clicks happened to be, and a marquee
 * has no meaningful order at all. Numbering the files by where the nodes sit is
 * what lets someone open the zip and match `03-...` back to the third node
 * they can see.
 */
function inReadingOrder(candidates: readonly BulkExportCandidate[]): BulkExportCandidate[] {
  return [...candidates].sort((a, b) => {
    const ay = a.y ?? 0
    const by = b.y ?? 0
    if (Math.abs(ay - by) > BULK_EXPORT_ROW_TOLERANCE) return ay - by
    return (a.x ?? 0) - (b.x ?? 0)
  })
}

function describe(files: number, skipped: number, blocked: BulkExportBlock | null) {
  if (blocked) return blocked.message
  if (files === 0) return "选中的节点里没有可导出的图片或视频"
  const tail = skipped > 0 ? `，跳过 ${skipped} 个` : ""
  return `导出 ${files} 个文件${tail}`
}

/**
 * What a bulk export would do, before any bytes are read.
 *
 * Nothing is dropped silently: a selected node that cannot be exported comes
 * back in `skipped` with a reason, because "12 selected, 9 exported" is a fact
 * the user can act on and a zip that quietly holds nine files is not.
 */
export function planBulkExport(input: {
  readonly candidates: readonly BulkExportCandidate[]
  readonly now?: Date
}): BulkExportPlan {
  const skipped: BulkExportSkip[] = []
  const exportable: BulkExportCandidate[] = []

  for (const candidate of input.candidates) {
    if (!candidate.kind) {
      skipped.push({ nodeId: candidate.nodeId, reason: "not-media" })
      continue
    }
    if (!candidate.ready) {
      skipped.push({ nodeId: candidate.nodeId, reason: "not-ready" })
      continue
    }
    exportable.push(candidate)
  }

  const ordered = inReadingOrder(exportable)
  const totalBytes = ordered.reduce((sum, candidate) => sum + (candidate.bytes ?? 0), 0)

  let blocked: BulkExportBlock | null = null
  if (ordered.length > BULK_EXPORT_MAX_FILES) {
    blocked = {
      reason: "too-many",
      message: `一次最多导出 ${BULK_EXPORT_MAX_FILES} 个文件，当前选中 ${ordered.length} 个`,
    }
  } else if (totalBytes > BULK_EXPORT_MAX_BYTES) {
    blocked = {
      reason: "too-large",
      message: `选中的文件合计约 ${Math.round(totalBytes / 1_000_000)} MB，超出一次导出的上限`,
    }
  }

  // Zero-padded so the archive sorts the same way in every file browser:
  // unpadded numbers put 10 between 1 and 2.
  const width = String(ordered.length).length
  const files: BulkExportFile[] = ordered.map((candidate, index) => {
    const kind = candidate.kind as BulkExportKind
    const prefix = String(index + 1).padStart(width, "0")
    return {
      nodeId: candidate.nodeId,
      kind,
      name: `${prefix}-${toExportFileStem(candidate.label, kind)}.${extensionFor(kind, candidate.mimeType)}`,
    }
  })

  const stamp = (input.now ?? new Date()).toISOString().slice(0, 10)

  return {
    files: blocked ? [] : files,
    skipped,
    archiveName: `lhy-canvas-${stamp}-${files.length}.zip`,
    blocked,
    summary: describe(blocked ? 0 : files.length, skipped.length, blocked),
  }
}

/**
 * How the skipped nodes are explained, grouped by reason.
 *
 * Listing every node id would be noise; one line per reason with a count is
 * what someone can actually check against the canvas.
 */
export function describeSkipped(skipped: readonly BulkExportSkip[]): string[] {
  const counts = new Map<BulkExportSkipReason, number>()
  for (const entry of skipped) {
    counts.set(entry.reason, (counts.get(entry.reason) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => `${count} 个${SKIP_LABELS[reason]}`)
}
