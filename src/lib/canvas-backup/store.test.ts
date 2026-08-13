import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import {
  atomicWriteStoreFile,
  cleanupStoreTemporaryFiles,
  ensureBackupReasonDirectory,
  withCanvasBackupWriter,
} from "./store"
import { makeTemporaryStore } from "./store-test-fixtures"

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

describe("canvas backup store primitives", () => {
  it("serializes concurrent writers for the same injected data root", async () => {
    const fixture = await makeTemporaryStore("lhy-store-queue-")
    cleanup.push(fixture.cleanup)
    const events: string[] = []
    let releaseFirst!: () => void
    let markFirstStarted!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    const firstStarted = new Promise<void>((resolve) => {
      markFirstStarted = resolve
    })

    const first = withCanvasBackupWriter(fixture.options, async () => {
      events.push("first-start")
      markFirstStarted()
      await firstGate
      events.push("first-end")
    })
    const second = withCanvasBackupWriter(fixture.options, async () => {
      events.push("second-start")
      events.push("second-end")
    })

    await firstStarted
    expect(events).toEqual(["first-start"])
    releaseFirst()
    await Promise.all([first, second])
    expect(events).toEqual(["first-start", "first-end", "second-start", "second-end"])
  })

  it("atomically publishes a file and leaves no temporary artifact", async () => {
    const fixture = await makeTemporaryStore("lhy-store-atomic-")
    cleanup.push(fixture.cleanup)
    const directory = await ensureBackupReasonDirectory("manual", fixture.options)

    await atomicWriteStoreFile(join(directory, "synthetic.zip"), Buffer.from("synthetic"), fixture.options)

    expect(await readdir(directory)).toEqual(["synthetic.zip"])
  })

  it("removes only owned interrupted temporary files", async () => {
    const root = await mkdtemp(join(tmpdir(), "lhy-store-cleanup-"))
    cleanup.push(() => rm(root, { recursive: true, force: true }))
    const fixture = await makeTemporaryStore("lhy-store-cleanup-data-")
    cleanup.push(fixture.cleanup)
    const directory = await ensureBackupReasonDirectory("automatic", fixture.options)
    await atomicWriteStoreFile(join(directory, ".lhy-backup-interrupted.tmp"), Buffer.from("partial"), fixture.options)
    await atomicWriteStoreFile(join(directory, "keep.zip"), Buffer.from("keep"), fixture.options)
    await atomicWriteStoreFile(join(directory, "foreign.tmp"), Buffer.from("foreign"), fixture.options)

    const result = await cleanupStoreTemporaryFiles(fixture.options)

    expect(result.removed).toBe(1)
    expect((await readdir(directory)).sort()).toEqual(["foreign.tmp", "keep.zip"])
  })
})
