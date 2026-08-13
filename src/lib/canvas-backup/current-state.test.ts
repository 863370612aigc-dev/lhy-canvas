import { access, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { persistCanvasAsset } from "../canvas/asset-storage"
import {
  compareUntouchedBrowserCanvas,
  publishCurrentCanvas,
  readCurrentCanvasState,
} from "./current-state"
import { stableStringify } from "./schema"
import {
  createMutableClock,
  expectPortableValue,
  makeStoreCanvas,
  makeStoreVersions,
  makeTemporaryStore,
  PNG_BYTES,
  VALID_MP4_BYTES,
  sha256,
  storeAssetResolver,
} from "./store-test-fixtures"

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(cleanup.splice(0).map((task) => task()))
})

describe("current canvas state", () => {
  it("compares every untouched browser/server matrix before allowing mutations or import", async () => {
    const fixture = await makeTemporaryStore("lhy-current-matrix-")
    cleanup.push(fixture.cleanup)
    const browser = { canvas: makeStoreCanvas("A"), versions: makeStoreVersions() }
    const before = stableStringify(browser)

    await expect(compareUntouchedBrowserCanvas(null, fixture.options)).resolves.toMatchObject({
      status: "empty",
      mutationsBlocked: false,
      importAllowed: false,
    })
    await expect(compareUntouchedBrowserCanvas(browser, fixture.options)).resolves.toMatchObject({
      status: "browser-new",
      mutationsBlocked: true,
      importAllowed: false,
      choices: ["use-browser"],
    })
    expect(stableStringify(browser)).toBe(before)

    await expect(
      publishCurrentCanvas({ baseRevision: null, ...browser }, fixture.options)
    ).rejects.toMatchObject({ code: "browser-new-ack-required", status: 409 })
    const published = await publishCurrentCanvas(
      { baseRevision: null, acknowledgement: "browser-new", ...browser },
      fixture.options
    )

    await expect(compareUntouchedBrowserCanvas(browser, fixture.options)).resolves.toMatchObject({
      status: "equal",
      browserRevision: published.revision,
      serverRevision: published.revision,
      mutationsBlocked: false,
      importAllowed: true,
    })
    await expect(
      compareUntouchedBrowserCanvas(
        { canvas: makeStoreCanvas("B"), versions: makeStoreVersions() },
        fixture.options
      )
    ).resolves.toMatchObject({
      status: "conflict",
      reason: "revision-mismatch",
      mutationsBlocked: true,
      importAllowed: false,
      choices: ["use-browser", "use-server"],
    })
    await expect(compareUntouchedBrowserCanvas(null, fixture.options)).resolves.toMatchObject({
      status: "conflict",
      reason: "browser-empty",
      choices: ["use-browser", "use-server"],
      mutationsBlocked: true,
      importAllowed: false,
    })
  })

  it("enforces CAS, persists canonical graph revisions, and is restart-readable", async () => {
    const fixture = await makeTemporaryStore("lhy-current-cas-")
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
    const statePath = join(fixture.options.dataRoot, "data", "current", "state.json")
    const beforeStale = await readFile(statePath)

    await expect(
      publishCurrentCanvas(
        {
          baseRevision: "0".repeat(64),
          canvas: makeStoreCanvas("stale"),
          versions: makeStoreVersions(),
        },
        options
      )
    ).rejects.toMatchObject({ code: "current-revision-conflict", status: 409 })
    expect(await readFile(statePath)).toEqual(beforeStale)

    clock.advance(1_000)
    const stateB = await publishCurrentCanvas(
      {
        baseRevision: stateA.revision,
        canvas: makeStoreCanvas("B"),
        versions: makeStoreVersions(),
      },
      options
    )
    expect(stateB.revision).not.toBe(stateA.revision)
    const restarted = await readCurrentCanvasState(fixture.options)
    expect(restarted).toEqual(stateB)
    expectPortableValue(restarted, fixture.options.dataRoot)
    expect(JSON.stringify(restarted)).not.toContain("synthetic-revision-A")
  })

  it("allows exactly one concurrent CAS writer and publishes no partial state", async () => {
    const fixture = await makeTemporaryStore("lhy-current-concurrent-")
    cleanup.push(fixture.cleanup)
    const initial = await publishCurrentCanvas(
      {
        baseRevision: null,
        acknowledgement: "browser-new",
        canvas: makeStoreCanvas("A"),
        versions: makeStoreVersions(),
      },
      fixture.options
    )

    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, index) =>
        publishCurrentCanvas(
          {
            baseRevision: initial.revision,
            canvas: makeStoreCanvas(`concurrent-${index}`),
            versions: makeStoreVersions(),
          },
          fixture.options
        )
      )
    )

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(7)
    const state = await readCurrentCanvasState(fixture.options)
    expect(state?.revision).toBe(
      (results.find((result) => result.status === "fulfilled") as PromiseFulfilledResult<{ revision: string }>).value.revision
    )
  })

  it("rejects non-allowlisted state fields and a graph that disagrees with the canvas", async () => {
    const fixture = await makeTemporaryStore("lhy-current-corrupt-")
    cleanup.push(fixture.cleanup)
    await publishCurrentCanvas(
      {
        baseRevision: null,
        acknowledgement: "browser-new",
        canvas: makeStoreCanvas("A"),
        versions: makeStoreVersions(),
      },
      fixture.options
    )
    const statePath = join(fixture.options.dataRoot, "data", "current", "state.json")
    const state = JSON.parse(await readFile(statePath, "utf8"))
    state.workspacePath = "C:\\private\\workspace"
    await writeFile(statePath, JSON.stringify(state))
    await expect(readCurrentCanvasState(fixture.options)).rejects.toMatchObject({
      code: "current-state-corrupt",
      status: 422,
    })

    delete state.workspacePath
    state.graph.versions = []
    await writeFile(statePath, JSON.stringify(state))
    await expect(readCurrentCanvasState(fixture.options)).rejects.toMatchObject({
      code: "current-state-corrupt",
      status: 422,
    })
  })

  it("prefers existing private assets and falls back to the supplied legacy resolver", async () => {
    const fixture = await makeTemporaryStore("lhy-current-reader-")
    cleanup.push(fixture.cleanup)
    await persistCanvasAsset(
      { bytes: PNG_BYTES, kind: "image", mimeType: "image/png" },
      fixture.options
    )
    const privateUrl = `/canvas-assets/${sha256(PNG_BYTES)}.png`
    const browser = { canvas: makeStoreCanvas("private-reader"), versions: makeStoreVersions() }
    const child = browser.canvas.records.find((record) => record.id === "asset:child")!
    child.props = { ...(child.props as object), src: privateUrl }
    browser.versions = browser.versions.map((version) =>
      version.versionId === "version-child" ? { ...version, src: privateUrl } : version
    )
    const resolver = vi.fn(storeAssetResolver)

    await compareUntouchedBrowserCanvas(browser, {
      ...fixture.options,
      resolveLocalAsset: resolver,
    })

    expect(resolver.mock.calls).toEqual([["/canvas-assets/clip.mp4"]])
  })

  it("rolls back newly materialized assets when current-state publication fails", async () => {
    const fixture = await makeTemporaryStore("lhy-current-publish-failure-")
    cleanup.push(fixture.cleanup)
    const options = {
      ...fixture.options,
      beforeCurrentStatePublish: () => {
        throw new Error("injected read-only current-state target")
      },
    }

    await expect(
      publishCurrentCanvas(
        {
          baseRevision: null,
          acknowledgement: "browser-new",
          canvas: makeStoreCanvas("publish-failure"),
          versions: makeStoreVersions(),
        },
        options
      )
    ).rejects.toMatchObject({ code: "current-state-write-failed", status: 500 })
    await expect(readCurrentCanvasState(fixture.options)).resolves.toBeNull()
    const assetRoot = join(fixture.options.dataRoot, "data", "canvas-assets")
    await expect(access(join(assetRoot, `${sha256(PNG_BYTES)}.png`))).rejects.toMatchObject({
      code: "ENOENT",
    })
    await expect(
      access(join(assetRoot, `${sha256(VALID_MP4_BYTES)}.mp4`))
    ).rejects.toMatchObject({ code: "ENOENT" })
  })
})
