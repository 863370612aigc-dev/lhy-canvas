import { execFile } from "node:child_process"
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { promisify } from "node:util"

import { describe, expect, it } from "vitest"

import { createStoredCanvasBackup, getStoredCanvasBackup, listStoredCanvasBackups } from "./create"
import {
  compareUntouchedBrowserCanvas,
  publishCurrentCanvas,
  readCurrentCanvasState,
} from "./current-state"
import {
  createMutableClock,
  makeStoreCanvas,
  makeStoreVersions,
  makeTemporaryStore,
  rejectedAssetResolver,
  sha256,
} from "./store-test-fixtures"

const execFileAsync = promisify(execFile)
const RESTART_RESULT_PREFIX = "LHY_CANVAS_RESTART_RESULT:"

describe("Todo 4 service evidence", () => {
  it("records restart-safe happy and typed failure artifacts under an injected root", async () => {
    const evidence = resolve(
      process.cwd(),
      ".omo/evidence/task-4-lhy-canvas-p1-data-safety-windows"
    )
    await mkdir(evidence, { recursive: true })
    const fixture = await makeTemporaryStore("lhy-todo4-evidence-")
    const clock = createMutableClock()
    const options = { ...fixture.options, now: clock.now }
    let cleanupVerified = false

    try {
      const stateA = await publishCurrentCanvas(
        {
          baseRevision: null,
          acknowledgement: "browser-new",
          canvas: makeStoreCanvas("A"),
          versions: makeStoreVersions(),
        },
        options
      )
      clock.advance(1_000)
      const stateB = await publishCurrentCanvas(
        {
          baseRevision: stateA.revision,
          canvas: makeStoreCanvas("B"),
          versions: makeStoreVersions(),
        },
        options
      )
      const manual = await createStoredCanvasBackup(
        { reason: "manual", expectedRevision: stateB.revision },
        options
      )
      if (manual.outcome !== "created") throw new Error("evidence backup was not created")
      clock.advance(10 * 60 * 1_000)
      const automatic = await createStoredCanvasBackup(
        { reason: "automatic", expectedRevision: stateB.revision },
        options
      )
      const history = await listStoredCanvasBackups({ verify: true }, options)
      const firstRead = await getStoredCanvasBackup(manual.backup.id, options)
      const secondRead = await getStoredCanvasBackup(manual.backup.id, options)
      const persistedState = await readCurrentCanvasState(options)
      const child = await execFileAsync(
        process.execPath,
        [
          resolve(process.cwd(), "src/lib/canvas-backup/fixtures/store-restart-harness.mjs"),
          options.dataRoot,
        ],
        { cwd: process.cwd() }
      )
      const resultOffset = child.stdout.lastIndexOf(RESTART_RESULT_PREFIX)
      expect(resultOffset).toBeGreaterThanOrEqual(0)
      const restarted = JSON.parse(
        child.stdout.slice(resultOffset + RESTART_RESULT_PREFIX.length).trim()
      ) as {
        revision: string
        versions: string[]
        history: Array<{ integrity: string; revision: string }>
        downloadedSha256: string
      }
      const statePath = join(options.dataRoot, "data", "current", "state.json")
      const stateHashBeforeFailures = sha256(await readFile(statePath))

      let staleCode = "none"
      try {
        await publishCurrentCanvas(
          {
            baseRevision: stateA.revision,
            canvas: makeStoreCanvas("stale"),
            versions: makeStoreVersions(),
          },
          options
        )
      } catch (error) {
        staleCode = (error as { code?: string }).code ?? "unknown"
      }
      const browserEmpty = await compareUntouchedBrowserCanvas(null, options)
      let lowSpaceCode = "none"
      try {
        await createStoredCanvasBackup(
          { reason: "pre-restore", expectedRevision: stateB.revision },
          { ...options, getFreeBytes: async () => 0 }
        )
      } catch (error) {
        lowSpaceCode = (error as { code?: string }).code ?? "unknown"
      }

      const childAsset = stateB.canvas.records.find((record) => record.id === "asset:child")
      const childUrl = (childAsset?.props as { src: string }).src
      await rm(
        join(options.dataRoot, "data", "canvas-assets", childUrl.slice("/canvas-assets/".length))
      )
      let unresolvedCode = "none"
      try {
        await createStoredCanvasBackup(
          { reason: "manual", expectedRevision: stateB.revision },
          { ...options, resolveLocalAsset: rejectedAssetResolver }
        )
      } catch (error) {
        unresolvedCode = (error as { code?: string }).code ?? "unknown"
      }
      const stateHashAfterFailures = sha256(await readFile(statePath))

      const happy = {
        scenario: "publish A, CAS publish B, create manual and automatic, verify/read twice",
        invocation:
          "npm test -- src/lib/canvas-backup/store-evidence.test.ts --reporter=verbose",
        observables: {
          stateARevision: stateA.revision,
          stateBRevision: stateB.revision,
          sameProcessReadableRevision: persistedState?.revision,
          freshProcessReadableRevision: restarted.revision,
          freshProcessVersionIds: restarted.versions,
          freshProcessVerifiedHistoryCount: restarted.history.filter(
            (entry) => entry.integrity === "verified"
          ).length,
          freshProcessDownloadSha256: restarted.downloadedSha256,
          manualOutcome: manual.outcome,
          automaticOutcome: automatic.outcome,
          history: history.map((entry) => ({
            id: entry.id,
            reason: entry.reason,
            revision: entry.revision,
            integrity: entry.integrity,
            bytes: entry.bytes,
            sha256: entry.sha256,
          })),
          repeatedDownloadEqual: Buffer.from(firstRead.bytes).equals(secondRead.bytes),
          archiveSha256: sha256(firstRead.bytes),
        },
      }
      const failure = {
        scenario: "stale CAS, browser-empty conflict, low space, unresolved asset",
        invocation:
          "npm test -- src/lib/canvas-backup/store-evidence.test.ts --reporter=verbose",
        observables: {
          staleCode,
          browserEmptyStatus: browserEmpty.status,
          browserEmptyBlocked: browserEmpty.mutationsBlocked,
          browserEmptyImportAllowed: browserEmpty.importAllowed,
          lowSpaceCode,
          unresolvedCode,
          currentStateHashUnchanged: stateHashAfterFailures === stateHashBeforeFailures,
          historyCountUnchanged: (await listStoredCanvasBackups({ verify: true }, options)).length === history.length,
        },
      }

      await writeFile(resolve(evidence, "sample-backup.zip"), firstRead.bytes)
      await writeFile(resolve(evidence, "service-happy.json"), `${JSON.stringify(happy, null, 2)}\n`, "utf8")
      await writeFile(resolve(evidence, "service-failure.json"), `${JSON.stringify(failure, null, 2)}\n`, "utf8")

      expect(happy.observables.stateBRevision).toBe(happy.observables.sameProcessReadableRevision)
      expect(happy.observables.stateBRevision).toBe(happy.observables.freshProcessReadableRevision)
      expect(happy.observables.freshProcessVerifiedHistoryCount).toBe(2)
      expect(happy.observables.freshProcessDownloadSha256).toMatch(/^[a-f0-9]{64}$/)
      expect(child.stdout).not.toContain(options.dataRoot)
      expect(happy.observables.repeatedDownloadEqual).toBe(true)
      expect(failure.observables).toMatchObject({
        staleCode: "current-revision-conflict",
        browserEmptyStatus: "conflict",
        browserEmptyBlocked: true,
        browserEmptyImportAllowed: false,
        lowSpaceCode: "backup-free-space-insufficient",
        unresolvedCode: "unresolved-asset",
        currentStateHashUnchanged: true,
        historyCountUnchanged: true,
      })
    } finally {
      await fixture.cleanup()
      await expect(access(fixture.root)).rejects.toMatchObject({ code: "ENOENT" })
      cleanupVerified = true
      await writeFile(
        resolve(evidence, "cleanup.txt"),
        "Injected temporary data root removed: true\nProduction user data root touched: false\n",
        "utf8"
      )
    }
    expect(cleanupVerified).toBe(true)
  }, 30_000)
})
