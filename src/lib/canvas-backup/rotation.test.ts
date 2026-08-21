import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { createStoredCanvasBackup, listStoredCanvasBackups } from "./create"
import { publishCurrentCanvas } from "./current-state"
import { getBackupStoreUsage, rotateVerifiedAutomaticBackups } from "./rotation"
import { cancelScheduledAutomaticBackup } from "./create"
import {
  createMutableClock,
  makeStoreCanvas,
  makeStoreVersions,
  makeTemporaryStore,
} from "./store-test-fixtures"

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  cancelScheduledAutomaticBackup()
  vi.useRealTimers()
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

describe("automatic backup coalescing and bounded rotation", () => {
  it("deduplicates identical revisions and coalesces changes for exactly ten minutes", async () => {
    const fixture = await makeTemporaryStore("lhy-rotation-coalesce-")
    cleanup.push(fixture.cleanup)
    const clock = createMutableClock()
    const options = { ...fixture.options, now: clock.now }
    const stateA = await publishCurrentCanvas(
      {
        baseRevision: null,
        acknowledgement: "browser-new",
        canvas: makeStoreCanvas("A"),
        versions: makeStoreVersions(),
      },
      options
    )
    const first = await createStoredCanvasBackup(
      { reason: "automatic", expectedRevision: stateA.revision },
      options
    )
    clock.advance(1_000)
    await expect(
      createStoredCanvasBackup(
        { reason: "automatic", expectedRevision: stateA.revision },
        options
      )
    ).resolves.toMatchObject({ outcome: "deduplicated", backup: { id: first.backup.id } })

    const stateB = await publishCurrentCanvas(
      {
        baseRevision: stateA.revision,
        canvas: makeStoreCanvas("B"),
        versions: makeStoreVersions(),
      },
      options
    )
    clock.advance(9 * 60 * 1_000 - 1_000)
    await expect(
      createStoredCanvasBackup(
        { reason: "automatic", expectedRevision: stateB.revision },
        options
      )
    ).resolves.toMatchObject({ outcome: "coalesced", pendingRevision: stateB.revision })
    clock.advance(60 * 1_000)
    await expect(
      createStoredCanvasBackup(
        { reason: "automatic", expectedRevision: stateB.revision },
        options
      )
    ).resolves.toMatchObject({ outcome: "created", backup: { revision: stateB.revision } })
  })

  it("wakes at the end of the coalescing window and backs up the latest quiet revision", async () => {
    const fixture = await makeTemporaryStore("lhy-rotation-quiet-")
    cleanup.push(fixture.cleanup)
    vi.useFakeTimers({ now: new Date("2026-08-12T06:00:00.000Z") })
    const options = { ...fixture.options, now: () => new Date(Date.now()) }
    const stateA = await publishCurrentCanvas(
      {
        baseRevision: null,
        acknowledgement: "browser-new",
        canvas: makeStoreCanvas("quiet-A"),
        versions: makeStoreVersions(),
      },
      options
    )
    await createStoredCanvasBackup(
      { reason: "automatic", expectedRevision: stateA.revision },
      options
    )
    await vi.advanceTimersByTimeAsync(60_000)
    const stateB = await publishCurrentCanvas(
      {
        baseRevision: stateA.revision,
        canvas: makeStoreCanvas("quiet-B"),
        versions: makeStoreVersions(),
      },
      options
    )

    await expect(
      createStoredCanvasBackup(
        { reason: "automatic", expectedRevision: stateB.revision },
        options
      )
    ).resolves.toMatchObject({ outcome: "coalesced", pendingRevision: stateB.revision })
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(9 * 60_000)
    await vi.waitFor(async () => {
      const entries = await listStoredCanvasBackups({ verify: true }, options)
      expect(entries.map((entry) => entry.revision)).toContain(stateB.revision)
    }, { timeout: 10_000, interval: 50 })

    const automatic = (await listStoredCanvasBackups({ verify: true }, options)).filter(
      (entry) => entry.reason === "automatic" && entry.integrity === "verified"
    )
    expect(automatic.map((entry) => entry.revision)).toContain(stateB.revision)
  })

  it("retains exactly the newest five verified automatic backups", async () => {
    const fixture = await makeTemporaryStore("lhy-rotation-five-")
    cleanup.push(fixture.cleanup)
    const clock = createMutableClock()
    const options = { ...fixture.options, now: clock.now }
    let state = await publishCurrentCanvas(
      {
        baseRevision: null,
        acknowledgement: "browser-new",
        canvas: makeStoreCanvas("0"),
        versions: makeStoreVersions(),
      },
      options
    )
    const createdIds: string[] = []

    for (let index = 0; index < 6; index += 1) {
      const result = await createStoredCanvasBackup(
        { reason: "automatic", expectedRevision: state.revision },
        options
      )
      if (result.outcome !== "created") throw new Error(`automatic ${index} was not created`)
      createdIds.push(result.backup.id)
      if (index < 5) {
        clock.advance(10 * 60 * 1_000)
        state = await publishCurrentCanvas(
          {
            baseRevision: state.revision,
            canvas: makeStoreCanvas(String(index + 1)),
            versions: makeStoreVersions(),
          },
          options
        )
      }
    }

    const automatic = (await listStoredCanvasBackups({ verify: true }, options)).filter(
      (entry) => entry.reason === "automatic" && entry.integrity === "verified"
    )
    expect(automatic).toHaveLength(5)
    expect(automatic.map((entry) => entry.id)).not.toContain(createdIds[0])
    expect(automatic.map((entry) => entry.id)).toEqual(createdIds.slice(1).reverse())
  })

  it("counts every class toward capacity and never rotates manual or pre-restore backups", async () => {
    const fixture = await makeTemporaryStore("lhy-rotation-preserve-")
    cleanup.push(fixture.cleanup)
    const clock = createMutableClock()
    let activePreRestoreIds = new Set<string>()
    const options = {
      ...fixture.options,
      now: clock.now,
      activePreRestoreBackupIds: async () => activePreRestoreIds,
    }
    let state = await publishCurrentCanvas(
      {
        baseRevision: null,
        acknowledgement: "browser-new",
        canvas: makeStoreCanvas("0"),
        versions: makeStoreVersions(),
      },
      options
    )
    const manual = await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: state.revision },
      options
    )
    const preRestore = await createStoredCanvasBackup(
      { reason: "pre-restore", expectedRevision: state.revision },
      options
    )
    activePreRestoreIds = new Set([preRestore.backup.id])

    for (let index = 0; index < 6; index += 1) {
      await createStoredCanvasBackup(
        { reason: "automatic", expectedRevision: state.revision },
        options
      )
      if (index < 5) {
        clock.advance(10 * 60 * 1_000)
        state = await publishCurrentCanvas(
          {
            baseRevision: state.revision,
            canvas: makeStoreCanvas(String(index + 1)),
            versions: makeStoreVersions(),
          },
          options
        )
      }
    }

    const history = await listStoredCanvasBackups({ verify: true }, options)
    expect(history).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: manual.backup.id, reason: "manual", integrity: "verified" }),
      expect.objectContaining({
        id: preRestore.backup.id,
        reason: "pre-restore",
        integrity: "verified",
      }),
    ]))
    const usage = await getBackupStoreUsage(options)
    expect(usage.bytes).toBe(history.reduce((sum, entry) => sum + entry.bytes, 0))
    expect(usage.files).toBe(history.length)
  })

  it("re-verifies an automatic archive immediately before deletion", async () => {
    const fixture = await makeTemporaryStore("lhy-rotation-reverify-")
    cleanup.push(fixture.cleanup)
    const state = await publishCurrentCanvas(
      {
        baseRevision: null,
        acknowledgement: "browser-new",
        canvas: makeStoreCanvas("A"),
        versions: makeStoreVersions(),
      },
      fixture.options
    )
    const created = await createStoredCanvasBackup(
      { reason: "automatic", expectedRevision: state.revision },
      fixture.options
    )
    if (created.outcome !== "created") throw new Error("rotation fixture was not created")
    const path = join(
      fixture.options.dataRoot,
      "backups",
      "automatic",
      `${created.backup.id}.zip`
    )
    const bytes = await readFile(path)
    bytes[Math.floor(bytes.length / 2)] ^= 1
    await writeFile(path, bytes)

    await expect(
      rotateVerifiedAutomaticBackups([created.backup], fixture.options)
    ).rejects.toMatchObject({ code: "backup-integrity-failed", status: 422 })
    await expect(readFile(path)).resolves.toEqual(bytes)
  })
})
