import { describe, expect, it, vi } from "vitest"

import {
  BULK_EXPORT_CONCURRENCY,
  collectExportEntries,
  describeExportOutcome,
} from "./collect"
import type { BulkExportFile } from "./plan"

function files(count: number): BulkExportFile[] {
  return Array.from({ length: count }, (_, index) => ({
    nodeId: `node-${index}`,
    name: `${index + 1}-file.png`,
    kind: "image" as const,
  }))
}

const bytesFor = (name: string) => new TextEncoder().encode(name)

describe("reading the files", () => {
  it("returns one entry per file, in plan order", async () => {
    const result = await collectExportEntries({
      files: files(3),
      read: async (file) => bytesFor(file.name),
    })
    expect(result.entries.map((entry) => entry.name)).toEqual([
      "1-file.png",
      "2-file.png",
      "3-file.png",
    ])
    expect(result.failed).toEqual([])
  })

  it("keeps plan order even when the reads finish out of order", async () => {
    // The numbering that the plan chose is what matches the canvas; letting
    // network timing reorder it would break that match.
    const delays = [30, 0, 15]
    const result = await collectExportEntries({
      files: files(3),
      read: (file) =>
        new Promise((resolve) => {
          const index = Number(file.name[0]) - 1
          setTimeout(() => resolve(bytesFor(file.name)), delays[index])
        }),
    })
    expect(result.entries.map((entry) => entry.name)).toEqual([
      "1-file.png",
      "2-file.png",
      "3-file.png",
    ])
  })

  it("does nothing, successfully, for an empty plan", async () => {
    const read = vi.fn()
    const result = await collectExportEntries({ files: [], read })
    expect(result.entries).toEqual([])
    expect(read).not.toHaveBeenCalled()
  })
})

describe("one broken file", () => {
  it("costs that file and nothing else", async () => {
    // Losing a whole export to one unreadable node is worse than a partial
    // archive plus a list of what is missing.
    const result = await collectExportEntries({
      files: files(3),
      read: async (file) => {
        if (file.nodeId === "node-1") throw new Error("原始文件读取失败：404")
        return bytesFor(file.name)
      },
    })
    expect(result.entries).toHaveLength(2)
    expect(result.failed).toEqual([
      { nodeId: "node-1", name: "2-file.png", message: "原始文件读取失败：404" },
    ])
  })

  it("reports a thrown non-Error without crashing", async () => {
    const result = await collectExportEntries({
      files: files(1),
      read: async () => { throw "boom" },
    })
    expect(result.failed[0]?.message).toBe("读取失败")
  })

  it("comes back empty, not thrown, when every file fails", async () => {
    const result = await collectExportEntries({
      files: files(2),
      read: async () => { throw new Error("nope") },
    })
    expect(result.entries).toEqual([])
    expect(result.failed).toHaveLength(2)
  })
})

describe("how many run at once", () => {
  it("never has more reads in flight than the limit", async () => {
    // The canvas is still fetching its own tiles; forty parallel asset reads
    // starve what the user is looking at.
    let inFlight = 0
    let peak = 0
    await collectExportEntries({
      files: files(12),
      concurrency: 3,
      read: async (file) => {
        inFlight += 1
        peak = Math.max(peak, inFlight)
        await new Promise((resolve) => setTimeout(resolve, 1))
        inFlight -= 1
        return bytesFor(file.name)
      },
    })
    expect(peak).toBe(3)
  })

  it("defaults to a small number rather than everything at once", () => {
    expect(BULK_EXPORT_CONCURRENCY).toBeGreaterThan(1)
    expect(BULK_EXPORT_CONCURRENCY).toBeLessThan(9)
  })

  it("treats a nonsense concurrency as one at a time", async () => {
    const result = await collectExportEntries({
      files: files(2),
      concurrency: 0,
      read: async (file) => bytesFor(file.name),
    })
    expect(result.entries).toHaveLength(2)
  })
})

describe("cancelling", () => {
  it("stops reading and says it was cancelled", async () => {
    const controller = new AbortController()
    const read = vi.fn(async (file: BulkExportFile) => {
      controller.abort()
      return bytesFor(file.name)
    })

    const result = await collectExportEntries({
      files: files(10),
      concurrency: 1,
      read,
      signal: controller.signal,
    })

    expect(result.aborted).toBe(true)
    expect(read).toHaveBeenCalledTimes(1)
  })

  it("reads nothing at all when it starts already cancelled", async () => {
    const controller = new AbortController()
    controller.abort()
    const read = vi.fn()
    const result = await collectExportEntries({
      files: files(3),
      read,
      signal: controller.signal,
    })
    expect(read).not.toHaveBeenCalled()
    expect(result.aborted).toBe(true)
  })
})

describe("progress", () => {
  it("reports each finished file against the total", async () => {
    const seen: [number, number][] = []
    await collectExportEntries({
      files: files(3),
      concurrency: 1,
      read: async (file) => bytesFor(file.name),
      onProgress: (done, total) => seen.push([done, total]),
    })
    expect(seen).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ])
  })

  it("counts a failed read as finished, so progress never stalls", async () => {
    const seen: number[] = []
    await collectExportEntries({
      files: files(2),
      concurrency: 1,
      read: async () => { throw new Error("nope") },
      onProgress: (done) => seen.push(done),
    })
    expect(seen).toEqual([1, 2])
  })
})

describe("what the user is told at the end", () => {
  const collection = (entries: number, failed: number, aborted = false) => ({
    entries: Array.from({ length: entries }, (_, index) => ({
      name: `${index}`,
      bytes: new Uint8Array(),
    })),
    failed: Array.from({ length: failed }, (_, index) => ({
      nodeId: `${index}`,
      name: `${index}`,
      message: "x",
    })),
    aborted,
  })

  it("states a partial success as a partial success", () => {
    // "导出完成" over an archive missing three files is the quiet inaccuracy
    // that makes someone stop trusting the feature.
    expect(describeExportOutcome(collection(9, 3))).toBe("已导出 9 个文件，3 个读取失败")
  })

  it("keeps the plain case plain", () => {
    expect(describeExportOutcome(collection(4, 0))).toBe("已导出 4 个文件")
  })

  it("does not claim success when nothing was read", () => {
    expect(describeExportOutcome(collection(0, 2))).toBe("导出失败：2 个文件都读不到")
    expect(describeExportOutcome(collection(0, 0))).toBe("没有可导出的文件")
  })

  it("says it was cancelled rather than reporting a count", () => {
    expect(describeExportOutcome(collection(3, 0, true))).toBe("已取消导出")
  })
})
