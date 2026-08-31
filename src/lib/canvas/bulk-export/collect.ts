import type { BulkExportFile } from "./plan"

/**
 * How many assets are read at once.
 *
 * The canvas is still rendering while an export runs, and it competes for the
 * same connection pool: forty simultaneous asset reads starve the tiles the
 * user is looking at. Four keeps the export moving without the canvas visibly
 * stalling.
 */
export const BULK_EXPORT_CONCURRENCY = 4

export type BulkExportEntry = {
  readonly name: string
  readonly bytes: Uint8Array
}

export type BulkExportFailure = {
  readonly nodeId: string
  readonly name: string
  readonly message: string
}

export type BulkExportCollection = {
  /** In plan order, whatever order the reads finished in. */
  readonly entries: readonly BulkExportEntry[]
  readonly failed: readonly BulkExportFailure[]
  readonly aborted: boolean
}

function messageOf(error: unknown) {
  return error instanceof Error && error.message ? error.message : "读取失败"
}

/**
 * Read every file in the plan, a few at a time.
 *
 * One unreadable asset must not cost the other thirty-nine: a partial archive
 * plus a list of what is missing is something the user can work with, and
 * losing the whole export to one broken node is not. Failures come back rather
 * than being thrown, so the caller always has both halves of the answer.
 *
 * Results are put back in plan order regardless of which read finished first,
 * so the numbering that `planBulkExport` chose still matches the canvas.
 */
export async function collectExportEntries(input: {
  readonly files: readonly BulkExportFile[]
  readonly read: (file: BulkExportFile) => Promise<Uint8Array>
  readonly concurrency?: number
  readonly signal?: AbortSignal
  readonly onProgress?: (done: number, total: number) => void
}): Promise<BulkExportCollection> {
  const { files, read, signal } = input
  const concurrency = Math.max(1, Math.trunc(input.concurrency ?? BULK_EXPORT_CONCURRENCY))
  const entries = new Array<BulkExportEntry | null>(files.length).fill(null)
  const failed: BulkExportFailure[] = []
  let next = 0
  let done = 0

  const worker = async () => {
    while (true) {
      if (signal?.aborted) return
      const index = next
      next += 1
      const file = files[index]
      if (!file) return

      try {
        const bytes = await read(file)
        if (signal?.aborted) return
        entries[index] = { name: file.name, bytes }
      } catch (error) {
        if (signal?.aborted) return
        failed.push({ nodeId: file.nodeId, name: file.name, message: messageOf(error) })
      }
      done += 1
      input.onProgress?.(done, files.length)
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(1, files.length)) }, worker)
  )

  return {
    entries: entries.filter((entry): entry is BulkExportEntry => entry !== null),
    failed,
    aborted: Boolean(signal?.aborted),
  }
}

/**
 * What to tell the user once the reads are done.
 *
 * A partial success is stated as a partial success. "导出完成" over an archive
 * missing three files is the kind of quiet inaccuracy that makes someone stop
 * trusting the whole feature.
 */
export function describeExportOutcome(collection: BulkExportCollection): string {
  if (collection.aborted) return "已取消导出"
  const saved = collection.entries.length
  const failures = collection.failed.length
  if (saved === 0) return failures > 0 ? `导出失败：${failures} 个文件都读不到` : "没有可导出的文件"
  if (failures === 0) return `已导出 ${saved} 个文件`
  return `已导出 ${saved} 个文件，${failures} 个读取失败`
}
