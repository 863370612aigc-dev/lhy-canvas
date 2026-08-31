import { execFile } from "node:child_process"
import { chmod, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { promisify } from "node:util"

import { afterEach, describe, expect, it, vi } from "vitest"

import { inspectCanvasBackup } from "./archive"
import { createStoredCanvasBackup, getStoredCanvasBackup, listStoredCanvasBackups } from "./create"
import { publishCurrentCanvas, readCurrentCanvasState } from "./current-state"
import {
  createMutableClock,
  expectPortableValue,
  makeStoreCanvas,
  makeStoreVersions,
  makeTemporaryStore,
  rejectedAssetResolver,
  sha256,
} from "./store-test-fixtures"

const cleanup: Array<() => Promise<void>> = []
const execFileAsync = promisify(execFile)
const RESTART_RESULT_PREFIX = "LHY_CANVAS_RESTART_RESULT:"

afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

async function publishA(options: Parameters<typeof publishCurrentCanvas>[1]) {
  return publishCurrentCanvas(
    {
      baseRevision: null,
      acknowledgement: "browser-new",
      canvas: makeStoreCanvas("A"),
      versions: makeStoreVersions(),
    },
    options
  )
}

describe("stored canvas backup creation and history", () => {
  it("atomically creates verified manual/automatic history and reads identical bytes twice", async () => {
    const fixture = await makeTemporaryStore("lhy-create-happy-")
    cleanup.push(fixture.cleanup)
    const clock = createMutableClock()
    const options = { ...fixture.options, now: clock.now }
    const state = await publishA(options)
    const manual = await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: state.revision },
      options
    )
    clock.advance(10 * 60 * 1_000)
    const automatic = await createStoredCanvasBackup(
      { reason: "automatic", expectedRevision: state.revision },
      options
    )

    expect(manual.outcome).toBe("created")
    expect(automatic.outcome).toBe("created")
    const history = await listStoredCanvasBackups({ verify: true }, options)
    expect(history.map((entry) => entry.reason)).toEqual(["automatic", "manual"])
    expect(history.every((entry) => entry.integrity === "verified")).toBe(true)
    const first = await getStoredCanvasBackup(manual.backup.id, options)
    const second = await getStoredCanvasBackup(manual.backup.id, options)
    expect(first.bytes).toEqual(second.bytes)
    expect(sha256(first.bytes)).toBe(manual.backup.sha256)
    expect(inspectCanvasBackup(first.bytes).revision).toBe(state.revision)
    expectPortableValue({ history, summary: first.summary }, fixture.options.dataRoot)

    const files = await readdir(join(fixture.options.dataRoot, "backups", "manual"))
    expect(files.filter((file) => file.endsWith(".tmp"))).toEqual([])

    const child = await execFileAsync(
      process.execPath,
      [
        resolve(process.cwd(), "src/lib/canvas-backup/fixtures/store-restart-harness.mjs"),
        fixture.options.dataRoot,
      ],
      { cwd: process.cwd() }
    )
    const resultOffset = child.stdout.lastIndexOf(RESTART_RESULT_PREFIX)
    expect(resultOffset).toBeGreaterThanOrEqual(0)
    const restarted = JSON.parse(
      child.stdout.slice(resultOffset + RESTART_RESULT_PREFIX.length).trim()
    ) as {
      revision: string
      history: Array<{ integrity: string; revision: string }>
      downloadedSha256: string
    }
    expect(restarted.revision).toBe(state.revision)
    expect(restarted.history).toHaveLength(2)
    expect(restarted.history.every((entry) => entry.integrity === "verified")).toBe(true)
    expect(restarted.downloadedSha256).toMatch(/^[a-f0-9]{64}$/)
    expect(child.stdout).not.toContain(fixture.options.dataRoot)
  }, 30_000)

  it("isolates corrupt history entries and blocks their download without disclosing paths", async () => {
    const fixture = await makeTemporaryStore("lhy-create-corrupt-")
    cleanup.push(fixture.cleanup)
    const state = await publishA(fixture.options)
    const created = await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: state.revision },
      fixture.options
    )
    if (created.outcome !== "created") throw new Error("manual fixture was not created")
    const archivePath = join(
      fixture.options.dataRoot,
      "backups",
      "manual",
      `${created.backup.id}.zip`
    )
    const bytes = await readFile(archivePath)
    bytes[Math.floor(bytes.length / 2)] ^= 1
    await writeFile(archivePath, bytes)

    const history = await listStoredCanvasBackups({ verify: true }, fixture.options)
    expect(history).toEqual([
      expect.objectContaining({
        id: created.backup.id,
        reason: "manual",
        integrity: "corrupt",
        errorCode: "backup-integrity-failed",
      }),
    ])
    expectPortableValue(history, fixture.options.dataRoot)
    await expect(getStoredCanvasBackup(created.backup.id, fixture.options)).rejects.toMatchObject({
      code: "backup-integrity-failed",
      status: 422,
    })
  })

  it("leaves current state and history unchanged when an asset becomes unresolved", async () => {
    const fixture = await makeTemporaryStore("lhy-create-unresolved-")
    cleanup.push(fixture.cleanup)
    const state = await publishA(fixture.options)
    const statePath = join(fixture.options.dataRoot, "data", "current", "state.json")
    const stateHash = sha256(await readFile(statePath))
    const childAsset = state.canvas.records.find((record) => record.id === "asset:child")
    const childUrl = (childAsset?.props as { src: string }).src
    const childName = childUrl.slice("/canvas-assets/".length)
    await rm(join(fixture.options.dataRoot, "data", "canvas-assets", childName))

    await expect(
      createStoredCanvasBackup(
        { reason: "manual", expectedRevision: state.revision },
        { ...fixture.options, resolveLocalAsset: rejectedAssetResolver }
      )
    ).rejects.toMatchObject({ code: "unresolved-asset" })
    expect(sha256(await readFile(statePath))).toBe(stateHash)
    expect(await listStoredCanvasBackups({ verify: true }, fixture.options)).toEqual([])
  })

  it("enforces exact all-class capacity and free-space boundaries", async () => {
    const exact = await makeTemporaryStore("lhy-create-capacity-exact-")
    cleanup.push(exact.cleanup)
    const exactClock = createMutableClock("2026-08-12T07:00:00.000Z")
    const exactOptions = { ...exact.options, now: exactClock.now }
    const exactState = await publishA(exactOptions)
    const exactProbe = await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: exactState.revision },
      exactOptions
    )
    if (exactProbe.outcome !== "created") throw new Error("exact capacity probe was not created")
    const exactArchiveBytes = exactProbe.backup.bytes
    await rm(
      join(
        exact.options.dataRoot,
        "backups",
        "manual",
        `${exactProbe.backup.id}.zip`
      )
    )
    const exactCreated = await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: exactState.revision },
      {
        ...exactOptions,
        maxStoreBytes: exactArchiveBytes,
        getFreeBytes: async () => exactArchiveBytes,
      }
    )
    expect(exactCreated).toMatchObject({ outcome: "created" })
    await expect(
      createStoredCanvasBackup(
        { reason: "pre-restore", expectedRevision: exactState.revision },
        {
          ...exactOptions,
          maxStoreBytes: exactArchiveBytes,
          getFreeBytes: async () => exactArchiveBytes,
        }
      )
    ).rejects.toMatchObject({ code: "backup-capacity-exceeded", status: 507 })
    expect(await listStoredCanvasBackups({ verify: true }, exactOptions)).toEqual([
      expect.objectContaining({ id: exactCreated.backup.id, reason: "manual" }),
    ])

    const over = await makeTemporaryStore("lhy-create-capacity-over-")
    cleanup.push(over.cleanup)
    const overClock = createMutableClock("2026-08-12T08:00:00.000Z")
    const overOptions = { ...over.options, now: overClock.now }
    const overState = await publishA(overOptions)
    const overProbe = await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: overState.revision },
      overOptions
    )
    if (overProbe.outcome !== "created") throw new Error("over capacity probe was not created")
    const overArchiveBytes = overProbe.backup.bytes
    await rm(
      join(
        over.options.dataRoot,
        "backups",
        "manual",
        `${overProbe.backup.id}.zip`
      )
    )
    await expect(
      createStoredCanvasBackup(
        { reason: "manual", expectedRevision: overState.revision },
        {
          ...overOptions,
          maxStoreBytes: overArchiveBytes - 1,
          getFreeBytes: async () => overArchiveBytes,
        }
      )
    ).rejects.toMatchObject({ code: "backup-capacity-exceeded", status: 507 })
    await expect(
      createStoredCanvasBackup(
        { reason: "manual", expectedRevision: overState.revision },
        {
          ...overOptions,
          maxStoreBytes: overArchiveBytes,
          getFreeBytes: async () => overArchiveBytes - 1,
        }
      )
    ).rejects.toMatchObject({ code: "backup-free-space-insufficient", status: 507 })
    expect(await listStoredCanvasBackups({ verify: true }, overOptions)).toEqual([])
  })

  it("returns sanitized failures for a read-only backup class", async () => {
    const fixture = await makeTemporaryStore("lhy-create-readonly-")
    cleanup.push(fixture.cleanup)
    const state = await publishA(fixture.options)
    const manualDirectory = join(fixture.options.dataRoot, "backups", "manual")
    await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: state.revision },
      fixture.options
    )
    // A read-only directory does not stop every caller: Windows ignores the
    // POSIX mode, and root bypasses the permission bits outright (which is how
    // this runs in a container). Where the mode cannot produce the failure,
    // inject it instead — the assertion below is the same either way.
    const canDenyWritesByMode =
      process.platform !== "win32" &&
      (typeof process.getuid !== "function" || process.getuid() !== 0)
    const failureOptions = canDenyWritesByMode
      ? fixture.options
      : {
          ...fixture.options,
          beforeBackupArchivePublish: () => {
            throw new Error("injected read-only backup target")
          },
        }
    if (canDenyWritesByMode) await chmod(manualDirectory, 0o500)
    try {
      await expect(
        createStoredCanvasBackup(
          { reason: "manual", expectedRevision: state.revision },
          failureOptions
        )
      ).rejects.toMatchObject({ code: "backup-write-failed", status: 500 })
    } finally {
      if (canDenyWritesByMode) await chmod(manualDirectory, 0o700)
    }
  })

  it("never overwrites an existing archive when an identifier collides", async () => {
    const fixture = await makeTemporaryStore("lhy-create-collision-")
    cleanup.push(fixture.cleanup)
    const clock = createMutableClock()
    const options = {
      ...fixture.options,
      now: clock.now,
      randomUUID: () => "00000000-0000-4000-8000-000000000000",
    }
    const state = await publishA(options)
    const first = await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: state.revision },
      options
    )
    if (first.outcome !== "created") throw new Error("collision fixture was not created")
    const before = await getStoredCanvasBackup(first.backup.id, options)

    await expect(
      createStoredCanvasBackup(
        { reason: "manual", expectedRevision: state.revision },
        options
      )
    ).rejects.toMatchObject({ code: "backup-write-failed", status: 500 })
    const after = await getStoredCanvasBackup(first.backup.id, options)
    expect(after.bytes).toEqual(before.bytes)
    expect(await listStoredCanvasBackups({ verify: true }, options)).toHaveLength(1)
  })

  it("does not read or expose environment, workspace, or credential canaries", async () => {
    vi.stubEnv("LHY_CANVAS_SECRET_CANARY", "ENV_SECRET_CANARY")
    const fixture = await makeTemporaryStore("lhy-create-canary-")
    cleanup.push(fixture.cleanup)
    const state = await publishA(fixture.options)
    const result = await createStoredCanvasBackup(
      { reason: "manual", expectedRevision: state.revision },
      fixture.options
    )
    const history = await listStoredCanvasBackups({ verify: true }, fixture.options)
    expectPortableValue({ result, history }, fixture.options.dataRoot)
    const persisted = await readCurrentCanvasState(fixture.options)
    expectPortableValue(persisted, fixture.options.dataRoot)
  })
})
