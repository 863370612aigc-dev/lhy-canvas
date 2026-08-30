import { describe, expect, it, vi } from "vitest"

import type { RuntimeImageVersion } from "@/lib/canvas-backup/schema"
import type { UntouchedCanvasComparison } from "@/lib/canvas-backup/current-state"

import {
  CanvasBackupClientError,
  captureBrowserCanvas,
  createCurrentCanvasManualBackup,
  createCanvasBackupApiClient,
  latestVerifiedAutomaticBackup,
  executeCanvasRestore,
  loadStoredServerCanvasIntoEmptyBrowser,
  persistReadyCanvasWorkspace,
  publishReadyCanvasMirror,
  resolveCanvasBoot,
  runGuardedCanvasBoot,
  resumeCanvasRestore,
  loadStoredServerCanvasWithSafety,
  type CanvasBackupApiClient,
  type CanvasRestorePreview,
} from "./backup-client"

const schema = {
  schemaVersion: 2,
  sequences: {},
}

function recordStore(records: Record<string, unknown>[]) {
  return {
    serialize: vi.fn((scope: string) => {
      expect(scope).toBe("document")
      return Object.fromEntries(records.map((record) => [String(record.id), record]))
    }),
    schema: { serialize: vi.fn(() => schema) },
  }
}

function canvasRecords(src = "/canvas-assets/example.png") {
  return [
    { id: "document:document", typeName: "document", name: "", meta: {} },
    { id: "page:page", typeName: "page", name: "Page 1", index: "a1", meta: {} },
    {
      id: "asset:image",
      typeName: "asset",
      type: "image",
      props: {
        name: "example.png",
        src,
        w: 64,
        h: 64,
        mimeType: "image/png",
        isAnimated: false,
      },
      meta: { versionId: "version:image" },
    },
    {
      id: "shape:image",
      typeName: "shape",
      type: "image",
      parentId: "page:page",
      index: "a1",
      x: 0,
      y: 0,
      rotation: 0,
      opacity: 1,
      isLocked: false,
      props: { assetId: "asset:image", w: 64, h: 64, altText: "example" },
      meta: { versionId: "version:image" },
    },
    // These records characterize the state that must never enter a backup revision.
    { id: "instance:instance", typeName: "instance", isReadonly: true },
    { id: "camera:page", typeName: "camera", x: 500, y: 600, z: 2 },
  ]
}

const version: RuntimeImageVersion = {
  versionId: "version:image",
  prompt: "example",
  src: "/canvas-assets/example.png",
  width: 64,
  height: 64,
  createdAt: "2026-08-12T08:00:00.000Z",
}

function response(body: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  })
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

describe("captureBrowserCanvas", () => {
  it("captures only document records, embeds reload-stable versions, and performs zero network work", async () => {
    const network = vi.fn()
    const first = await captureBrowserCanvas(
      { store: recordStore(canvasRecords()) },
      [version],
      { readBlobUrl: network }
    )
    const second = await captureBrowserCanvas(
      {
        store: recordStore([
          ...first.canvas.records,
          { id: "camera:page", typeName: "camera", x: -99, y: -88, z: 0.25 },
        ]),
      },
      undefined,
      { readBlobUrl: network }
    )

    expect(first.canvas.records.map(({ typeName }) => typeName)).not.toContain("instance")
    expect(first.canvas.records.map(({ typeName }) => typeName)).not.toContain("camera")
    expect(first.versions).toEqual([version])
    expect(second.versions).toEqual([version])
    expect(second.revision).toBe(first.revision)
    expect(network).not.toHaveBeenCalled()
  })

  it("resolves only browser-owned blob bytes and never fetches a remote asset", async () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
    const readBlobUrl = vi.fn(async () => ({ bytes: png, mimeType: "image/png" }))
    const blobVersion = { ...version, src: "blob:http://localhost/blob-image" }

    const captured = await captureBrowserCanvas(
      { store: recordStore(canvasRecords(blobVersion.src)) },
      [blobVersion],
      { readBlobUrl }
    )

    expect(readBlobUrl).toHaveBeenCalledOnce()
    expect(captured.browser.browserOwnedAssets).toEqual([
      {
        url: blobVersion.src,
        mimeType: "image/png",
        bytesBase64: "iVBORw0KGgo=",
      },
    ])

    const remoteReader = vi.fn()
    await expect(
      captureBrowserCanvas(
        { store: recordStore(canvasRecords("https://example.invalid/a.png")) },
        [{ ...version, src: "https://example.invalid/a.png" }],
        { readBlobUrl: remoteReader }
      )
    ).rejects.toMatchObject({ code: "unresolved-remote-asset" })
    expect(remoteReader).not.toHaveBeenCalled()
  })

  it("rejects encoded separators and Windows device names in local asset URLs", async () => {
    for (const source of [
      "/canvas-assets/%2e%2e%2fsecret.png",
      "/canvas-assets/COM%C2%B9.png",
    ]) {
      await expect(
        captureBrowserCanvas(
          { store: recordStore(canvasRecords(source)) },
          [{ ...version, src: source }]
        )
      ).rejects.toMatchObject({ code: "unresolved-remote-asset" })
    }
  })
})

describe("createCanvasBackupApiClient", () => {
  it("adds the project scope header to every backup request", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      response({ state: null, pendingRestore: null }),
    )
    const client = createCanvasBackupApiClient({ fetcher, projectId: "project-123" })

    await client.getState()

    expect(fetcher.mock.calls[0][0]).toBe("/api/canvas-backups/state")
    expect(new Headers(fetcher.mock.calls[0][1]?.headers).get("x-lhy-canvas-project"))
      .toBe("project-123")
  })

  it("uses only bounded same-origin backup endpoints and preserves typed failures", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response({ comparison: { status: "equal" } }))
      .mockResolvedValueOnce(
        response(
          { error: "A canvas restore is pending", code: "restore-locked" },
          423
        )
      )
    const client = createCanvasBackupApiClient({ fetcher })
    const browser = (await captureBrowserCanvas(
      { store: recordStore(canvasRecords()) },
      [version]
    )).browser

    await expect(client.compare(browser)).resolves.toEqual({ status: "equal" })
    await expect(client.createBackup("manual")).rejects.toMatchObject({
      code: "restore-locked",
      status: 423,
      retryable: true,
    })
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      "/api/canvas-backups/state",
      "/api/canvas-backups",
    ])
  })
})

describe("current manual backup", () => {
  it("captures a debounce-new editor document and blob bytes before CAS publish, backup, and download", async () => {
    let records: Record<string, unknown>[] = canvasRecords()
    const editor = { store: recordStore(records) }
    const old = await captureBrowserCanvas(editor, [version])
    const blobVersion = {
      ...version,
      src: "blob:http://localhost/debounce-latest",
    }
    records = [
      ...canvasRecords(blobVersion.src),
      {
        id: "shape:debounce-latest",
        typeName: "shape",
        type: "geo",
        parentId: "page:page",
        index: "a2",
        x: 20,
        y: 20,
        rotation: 0,
        opacity: 1,
        isLocked: false,
        props: { geo: "rectangle", w: 80, h: 60 },
        meta: {},
      },
    ]
    editor.store = recordStore(records)
    const log: string[] = []
    const api = restoreApi(log)
    const publishedRevision = "9".repeat(64)
    api.publish = vi.fn(async ({ browser, baseRevision }) => {
      log.push("publish-current")
      expect(baseRevision).toBe(old.revision)
      expect(
        browser.canvas.records.some(
          (record: { id: string }) => record.id === "shape:debounce-latest"
        )
      ).toBe(true)
      expect(browser.browserOwnedAssets).toEqual([
        {
          url: blobVersion.src,
          mimeType: "image/png",
          bytesBase64: "iVBORw0KGgo=",
        },
      ])
      return storedState(publishedRevision, browser.canvas, browser.versions)
    })
    api.createBackup = vi.fn(async (reason, revision) => {
      log.push(`backup:${reason}:${revision}`)
      return verifiedBackupResult(revision ?? "")
    })
    api.downloadBackup = vi.fn(async () => {
      log.push("download")
      return { blob: new Blob(["zip"]), fileName: "current.zip" }
    })
    const saveDownload = vi.fn(() => log.push("save-download"))

    await createCurrentCanvasManualBackup({
      api,
      capture: async () => {
        log.push("capture-current")
        return captureBrowserCanvas(editor, [blobVersion], {
          readBlobUrl: async () => ({
            bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
            mimeType: "image/png",
          }),
        })
      },
      getServerRevision: () => old.revision,
      onPublished: vi.fn(),
      saveDownload,
      signal: new AbortController().signal,
      isCurrent: () => true,
    })

    expect(log).toEqual([
      "capture-current",
      "publish-current",
      `backup:manual:${publishedRevision}`,
      "download",
      "save-download",
    ])
  })

  it("stops before backup and download when the current-state CAS publish conflicts", async () => {
    const api = restoreApi([])
    api.publish = vi.fn(async () => {
      throw new CanvasBackupClientError(
        "current-revision-conflict",
        "画布版本已变化，请刷新后重试",
        409,
        true
      )
    })
    api.createBackup = vi.fn()
    api.downloadBackup = vi.fn()

    await expect(
      createCurrentCanvasManualBackup({
        api,
        capture: async () => capturedWithRevision("2".repeat(64)),
        getServerRevision: () => "1".repeat(64),
        onPublished: vi.fn(),
      })
    ).rejects.toMatchObject({ code: "current-revision-conflict" })
    expect(api.createBackup).not.toHaveBeenCalled()
    expect(api.downloadBackup).not.toHaveBeenCalled()
  })
})

describe("guarded canvas lifecycle", () => {
  it("ignores an old delayed mount after a new editor mount becomes current", async () => {
    const oldCompare = deferred<UntouchedCanvasComparison>()
    const oldApi = restoreApi([])
    oldApi.getState = vi.fn(async () => ({ state: null, pendingRestore: null }))
    oldApi.compare = vi.fn(() => oldCompare.promise)
    const newApi = restoreApi([])
    newApi.getState = vi.fn(async () => ({ state: null, pendingRestore: null }))
    newApi.compare = vi.fn(async () => equalComparison("2".repeat(64)))
    let activeMount = "old"
    const mutations: string[] = []

    const oldRun = runGuardedCanvasBoot({
      api: oldApi,
      capture: async () => capturedWithRevision("1".repeat(64)),
      isCurrent: () => activeMount === "old",
      onVersions: () => mutations.push("old:versions"),
      onState: (state) => mutations.push(`old:${state}`),
      onResolved: () => {
        mutations.push(
          "old:migrate",
          "old:listener",
          "old:save",
          "old:state"
        )
      },
      onError: () => {
        mutations.push("old:error")
      },
    })
    await Promise.resolve()
    activeMount = "new"
    mutations.length = 0
    await runGuardedCanvasBoot({
      api: newApi,
      capture: async () => capturedWithRevision("2".repeat(64)),
      isCurrent: () => activeMount === "new",
      onVersions: () => mutations.push("new:versions"),
      onState: (state) => mutations.push(`new:${state}`),
      onResolved: () => {
        mutations.push("new:activate")
      },
      onError: () => {
        mutations.push("new:error")
      },
    })
    oldCompare.resolve(equalComparison("1".repeat(64)))
    await oldRun

    expect(mutations).toContain("new:activate")
    expect(mutations.some((entry) => entry.startsWith("old:"))).toBe(false)
  })

  it("does not persist workspace data when readiness changes during capture", async () => {
    const capture = deferred<ReturnType<typeof capturedWithRevision>>()
    let ready = true
    const persist = vi.fn()
    const operation = persistReadyCanvasWorkspace({
      capture: () => capture.promise,
      isCurrent: () => ready,
      persist,
    })
    ready = false
    capture.resolve(capturedWithRevision("3".repeat(64)))
    await operation
    expect(persist).not.toHaveBeenCalled()
  })

  it("does not publish after a stale capture or update state/create automatic backup after a stale publish", async () => {
    const capture = deferred<ReturnType<typeof capturedWithRevision>>()
    let ready = true
    const api = restoreApi([])
    const publish = deferred<ReturnType<typeof storedState>>()
    api.publish = vi.fn(() => publish.promise)
    api.createBackup = vi.fn()
    const onPublished = vi.fn()
    const first = publishReadyCanvasMirror({
      api,
      capture: () => capture.promise,
      isCurrent: () => ready,
      getServerRevision: () => "3".repeat(64),
      getAcknowledgement: () => undefined,
      onPublished,
    })
    ready = false
    capture.resolve(capturedWithRevision("4".repeat(64)))
    await first
    expect(api.publish).not.toHaveBeenCalled()

    ready = true
    const second = publishReadyCanvasMirror({
      api,
      capture: async () => capturedWithRevision("5".repeat(64)),
      isCurrent: () => ready,
      getServerRevision: () => "3".repeat(64),
      getAcknowledgement: () => undefined,
      onPublished,
    })
    await vi.waitFor(() => expect(api.publish).toHaveBeenCalledOnce())
    ready = false
    publish.resolve(storedState("5".repeat(64)))
    await second
    expect(onPublished).not.toHaveBeenCalled()
    expect(api.createBackup).not.toHaveBeenCalled()
  })
})

describe("resolveCanvasBoot", () => {
  it.each([
    ["empty", "ready"],
    ["equal", "ready"],
    ["browser-new", "ready"],
    ["conflict", "conflict"],
  ] as const)("maps the %s comparison without activating mutations", async (status, expected) => {
    const log: string[] = []
    const captured = await captureBrowserCanvas(
      { store: recordStore(canvasRecords()) },
      [version]
    )
    const api = restoreApi([])
    api.getState = vi.fn(async () => {
      log.push("get-state")
      return { state: null, pendingRestore: null }
    })
    api.compare = vi.fn(async (): Promise<UntouchedCanvasComparison> => {
      log.push("compare")
      if (status === "empty") {
        return {
          status,
          browserRevision: null,
          serverRevision: null,
          mutationsBlocked: false,
          importAllowed: false,
          choices: [],
        }
      }
      if (status === "equal") {
        return {
          status,
          browserRevision: captured.revision,
          serverRevision: captured.revision,
          mutationsBlocked: false,
          importAllowed: true,
          choices: [],
        }
      }
      if (status === "browser-new") {
        return {
          status,
          browserRevision: captured.revision,
          serverRevision: null,
          mutationsBlocked: true,
          importAllowed: false,
          choices: ["use-browser"],
        }
      }
      return {
        status,
        reason: "revision-mismatch",
        browserRevision: captured.revision,
        serverRevision: "f".repeat(64),
        mutationsBlocked: true,
        importAllowed: false,
        choices: ["use-browser", "use-server"],
      }
    })
    api.publish = vi.fn(async ({ browser }) =>
      storedState(captured.revision, browser.canvas, browser.versions)
    )

    const result = await resolveCanvasBoot({
      api,
      capture: async () => {
        log.push("capture-untouched")
        return captured
      },
      onVersions: () => log.push("rehydrate-versions"),
      onState: (state) => log.push(`state:${state}`),
    })

    expect(result.state).toBe(expected)
    if (status === "browser-new") {
      expect(api.publish).toHaveBeenCalledWith({
        browser: captured.browser,
        baseRevision: null,
        acknowledgement: "browser-new",
      })
      expect(result.serverState?.revision).toBe(captured.revision)
    }
    expect(log.slice(0, 4)).toEqual([
      "capture-untouched",
      "rehydrate-versions",
      "state:comparing",
      "get-state",
    ])
    expect(log).toContain("compare")
    expect(log.at(-1)).toBe(`state:${expected}`)
  })

  it("falls back to the explicit browser choice when automatic first publish fails", async () => {
    const captured = capturedWithRevision("a".repeat(64))
    const api = restoreApi([])
    api.getState = vi.fn(async () => ({ state: null, pendingRestore: null }))
    api.compare = vi.fn(async () => ({
      status: "browser-new" as const,
      browserRevision: captured.revision,
      serverRevision: null,
      mutationsBlocked: true as const,
      importAllowed: false as const,
      choices: ["use-browser"] as ["use-browser"],
    }))
    api.publish = vi.fn(async () => {
      throw new Error("disk unavailable")
    })

    const result = await resolveCanvasBoot({ api, capture: async () => captured })

    expect(result.state).toBe("conflict")
    expect(result.comparison?.status).toBe("browser-new")
  })

  it("surfaces a pending journal before comparison", async () => {
    const captured = await captureBrowserCanvas(
      { store: recordStore(canvasRecords()) },
      [version]
    )
    const api = restoreApi([])
    const pending = (await api.continueRestore("restore_journal")).restore.journal
    api.getState = vi.fn(async () => ({ state: null, pendingRestore: pending }))
    api.compare = vi.fn()

    const result = await resolveCanvasBoot({
      api,
      capture: async () => captured,
    })

    expect(result.state).toBe("restore-pending")
    expect(result.pendingRestore).toEqual(pending)
    expect(api.compare).not.toHaveBeenCalled()
  })

  it("does not run the caller activation hook until comparison resolves ready", async () => {
    const captured = await captureBrowserCanvas(
      { store: recordStore(canvasRecords()) },
      [version]
    )
    const compare = deferred<UntouchedCanvasComparison>()
    const activate = vi.fn()
    const api = restoreApi([])
    api.getState = vi.fn(async () => ({ state: null, pendingRestore: null }))
    api.compare = vi.fn(() => compare.promise)

    const boot = resolveCanvasBoot({ api, capture: async () => captured }).then(
      (resolution) => {
        if (resolution.state === "ready") activate()
      }
    )
    await Promise.resolve()
    await Promise.resolve()
    expect(activate).not.toHaveBeenCalled()

    compare.resolve({
      status: "equal",
      browserRevision: captured.revision,
      serverRevision: captured.revision,
      mutationsBlocked: false,
      importAllowed: true,
      choices: [],
    })
    await boot
    expect(activate).toHaveBeenCalledOnce()
  })
})

describe("loadStoredServerCanvasIntoEmptyBrowser", () => {
  it("loads and verifies the server copy without overwriting or backing up an empty browser", async () => {
    const revision = "b".repeat(64)
    const api = restoreApi([])
    const server = storedState(revision)
    const adapter = {
      parseCanvas: vi.fn(async () => ({ snapshot: "server" })),
      loadParsedCanvas: vi.fn(async () => undefined),
      clearHistory: vi.fn(),
      captureRevision: vi.fn(async () => revision),
      rehydrateVersions: vi.fn(),
    }

    await expect(loadStoredServerCanvasIntoEmptyBrowser({ api, serverState: server, adapter }))
      .resolves.toEqual({ revision })
    expect(api.publish).not.toHaveBeenCalled()
    expect(api.createBackup).not.toHaveBeenCalled()
    expect(adapter.loadParsedCanvas).toHaveBeenCalledWith({ snapshot: "server" })
    expect(adapter.rehydrateVersions).toHaveBeenCalledWith(server.canvas)
  })
})

const preview: CanvasRestorePreview = {
  token: "t".repeat(43),
  archiveSha256: "a".repeat(64),
  targetRevision: "b".repeat(64),
  serverBaseRevision: "c".repeat(64),
  browserBaseRevision: "c".repeat(64),
  expiresAt: "2026-08-12T08:15:00.000Z",
  canvas: { tldrawFileFormatVersion: 1, schema, records: [] },
  graph: { schemaVersion: "1.0.0", versions: [], mediaReferences: [] },
  imageCount: 2,
  videoCount: 1,
  warnings: [],
  conflicts: [],
  backupVersion: "1.0.0",
  appVersion: "2.1.3",
  schemaVersion: "1.0.0",
}

function restoreApi(log: string[]): CanvasBackupApiClient {
  const journal = {
    format: "lhy-canvas-restore-journal" as const,
    schemaVersion: 1 as const,
    id: "restore_journal",
    phase: "server-committed" as const,
    mode: "restore" as const,
    stagingId: "staging_id",
    archiveSha256: preview.archiveSha256,
    targetRevision: preview.targetRevision,
    preRestoreRevision: preview.browserBaseRevision,
    preRestoreBackupId: "pre_restore",
    serverBaseRevision: preview.serverBaseRevision,
    browserBaseRevision: preview.browserBaseRevision,
    expectedBrowserRevision: preview.targetRevision,
    createdAt: "2026-08-12T08:00:00.000Z",
    updatedAt: "2026-08-12T08:01:00.000Z",
  }
  return {
    getState: vi.fn(),
    compare: vi.fn(),
    publish: vi.fn(),
    listBackups: vi.fn(),
    createBackup: vi.fn(async (reason) => {
      log.push(`backup:${reason}`)
      return {
        outcome: "created" as const,
        backup: {
          id: "pre_restore",
          reason,
          revision: preview.browserBaseRevision,
          integrity: "verified" as const,
          createdAt: "2026-08-12T08:00:00.000Z",
          bytes: 1,
          sha256: "d".repeat(64),
          fileName: "backup.zip",
        },
      }
    }),
    downloadBackup: vi.fn(),
    previewStored: vi.fn(),
    previewUpload: vi.fn(),
    getPendingRestore: vi.fn(),
    commitRestore: vi.fn(async () => {
      log.push("commit")
      return { restore: { journal, revision: preview.targetRevision, canvas: preview.canvas, graph: preview.graph } }
    }),
    continueRestore: vi.fn(async () => {
      log.push("continue")
      return { restore: { journal, revision: preview.targetRevision, canvas: preview.canvas, graph: preview.graph } }
    }),
    rollbackRestore: vi.fn(async () => {
      log.push("rollback")
      const rollbackRevision = "c".repeat(64)
      return {
        restore: {
          journal: {
            ...journal,
            expectedBrowserRevision: rollbackRevision,
            mode: "rollback" as const,
          },
          revision: rollbackRevision,
          canvas: preview.canvas,
          graph: preview.graph,
        },
      }
    }),
    markBrowserImported: vi.fn(async ({ revision }) => {
      log.push(`browser-imported:${revision}`)
      return { journal: { ...journal, phase: "browser-imported" as const } }
    }),
    verifyRestore: vi.fn(async ({ revision }) => {
      log.push(`verify:${revision}`)
      return { journal: { ...journal, phase: "verified" as const } }
    }),
  }
}

describe("restore browser handoff", () => {
  it("parses before any server mutation, creates pre-restore backup before commit, then loads and verifies", async () => {
    const log: string[] = []
    const api = restoreApi(log)
    const adapter = {
      parseCanvas: vi.fn(async () => {
        log.push("parse")
        return { snapshot: "target" }
      }),
      loadParsedCanvas: vi.fn(async () => {
        log.push("load")
      }),
      clearHistory: vi.fn(() => {
        log.push("clear-history")
      }),
      captureRevision: vi.fn(async () => {
        log.push("capture-revision")
        return preview.targetRevision
      }),
      rehydrateVersions: vi.fn(() => {
        log.push("rehydrate")
      }),
    }

    await executeCanvasRestore({ api, preview, adapter })

    expect(log).toEqual([
      "parse",
      "backup:pre-restore",
      "commit",
      "load",
      "clear-history",
      "rehydrate",
      "capture-revision",
      `browser-imported:${preview.targetRevision}`,
      `verify:${preview.targetRevision}`,
    ])
  })

  it("never commits or loads when parsing or pre-restore creation fails", async () => {
    const log: string[] = []
    const api = restoreApi(log)
    const adapter = {
      parseCanvas: vi.fn(async () => {
        throw new Error("parse failed")
      }),
      loadParsedCanvas: vi.fn(),
      clearHistory: vi.fn(),
      captureRevision: vi.fn(),
      rehydrateVersions: vi.fn(),
    }

    await expect(executeCanvasRestore({ api, preview, adapter })).rejects.toThrow(
      "parse failed"
    )
    expect(api.createBackup).not.toHaveBeenCalled()
    expect(api.commitRestore).not.toHaveBeenCalled()
    expect(adapter.loadParsedCanvas).not.toHaveBeenCalled()
  })

  it("rolls the browser and server back when post-commit verification fails", async () => {
    const log: string[] = []
    const api = restoreApi(log)
    let captureCount = 0
    const adapter = {
      parseCanvas: vi.fn(async () => {
        log.push("parse")
        return { snapshot: "parsed" }
      }),
      loadParsedCanvas: vi.fn(async () => {
        log.push("load")
      }),
      clearHistory: vi.fn(() => {
        log.push("clear-history")
      }),
      captureRevision: vi.fn(async () => {
        captureCount += 1
        log.push("capture-revision")
        return captureCount === 1 ? "e".repeat(64) : preview.browserBaseRevision
      }),
      rehydrateVersions: vi.fn(() => {
        log.push("rehydrate")
      }),
    }

    await expect(
      executeCanvasRestore({ api, preview, adapter })
    ).rejects.toMatchObject({ code: "restore-rolled-back" })
    expect(log).toContain("rollback")
    expect(log.at(-2)).toBe(`browser-imported:${preview.browserBaseRevision}`)
    expect(log.at(-1)).toBe(`verify:${preview.browserBaseRevision}`)
  })

  it("continues a pending journal and completes the browser handshake once", async () => {
    const log: string[] = []
    const api = restoreApi(log)
    const adapter = {
      parseCanvas: vi.fn(async () => ({ snapshot: "target" })),
      loadParsedCanvas: vi.fn(),
      clearHistory: vi.fn(),
      captureRevision: vi.fn(async () => preview.targetRevision),
      rehydrateVersions: vi.fn(),
    }

    const result = await resumeCanvasRestore({
      api,
      journalId: "restore_journal",
      action: "continue",
      adapter,
    })

    expect(result.revision).toBe(preview.targetRevision)
    expect(api.continueRestore).toHaveBeenCalledOnce()
    expect(api.markBrowserImported).toHaveBeenCalledOnce()
    expect(api.verifyRestore).toHaveBeenCalledOnce()
  })

  it("resumes a browser-imported journal without repeating its import acknowledgement", async () => {
    const log: string[] = []
    const api = restoreApi(log)
    const continued = await api.continueRestore("restore_journal")
    api.continueRestore = vi.fn(async () => ({
      restore: {
        ...continued.restore,
        journal: {
          ...continued.restore.journal,
          phase: "browser-imported" as const,
        },
      },
    }))
    const adapter = {
      parseCanvas: vi.fn(async () => ({ snapshot: "target" })),
      loadParsedCanvas: vi.fn(),
      clearHistory: vi.fn(),
      captureRevision: vi.fn(async () => preview.targetRevision),
      rehydrateVersions: vi.fn(),
    }

    await resumeCanvasRestore({
      api,
      journalId: "restore_journal",
      action: "continue",
      adapter,
    })

    expect(api.markBrowserImported).not.toHaveBeenCalled()
    expect(api.verifyRestore).toHaveBeenCalledOnce()
  })

  it("creates a verified browser safety backup before replacing a divergent browser with server state", async () => {
    const log: string[] = []
    const api = restoreApi(log)
    const browserRevision = "7".repeat(64)
    const serverRevision = "8".repeat(64)
    const browser = capturedWithRevision(browserRevision)
    const server = storedState(serverRevision)
    api.publish = vi
      .fn()
      .mockImplementationOnce(async ({ browser: payload, baseRevision }) => {
        log.push("publish-browser")
        expect(baseRevision).toBe(serverRevision)
        expect(payload).toBe(browser.browser)
        return storedState(browserRevision, payload.canvas, payload.versions)
      })
      .mockImplementationOnce(async ({ browser: payload, baseRevision }) => {
        log.push("publish-server")
        expect(baseRevision).toBe(browserRevision)
        expect(payload.canvas).toBe(server.canvas)
        return server
      })
    api.createBackup = vi.fn(async (reason, revision) => {
      log.push(`backup:${reason}:${revision}`)
      return verifiedBackupResult(revision ?? "")
    })
    const adapter = serverChoiceAdapter(log, serverRevision, browserRevision)

    const result = await loadStoredServerCanvasWithSafety({
      api,
      serverState: server,
      captureBrowser: async () => {
        log.push("capture-browser")
        return browser
      },
      adapter,
    })

    expect(result.revision).toBe(serverRevision)
    expect(log).toEqual([
      "parse-server",
      "capture-browser",
      "parse-browser",
      "publish-browser",
      `backup:pre-restore:${browserRevision}`,
      "publish-server",
      "load-server",
      "clear-history",
      "rehydrate-server",
      "capture-server-revision",
    ])
  })

  it("does not load server state and restores the server pointer when browser safety verification fails", async () => {
    const log: string[] = []
    const api = restoreApi(log)
    const browserRevision = "7".repeat(64)
    const serverRevision = "8".repeat(64)
    const browser = capturedWithRevision(browserRevision)
    const server = storedState(serverRevision)
    api.publish = vi
      .fn()
      .mockImplementationOnce(async () => {
        log.push("publish-browser")
        return storedState(browserRevision)
      })
      .mockImplementationOnce(async () => {
        log.push("restore-server-pointer")
        return server
      })
    api.createBackup = vi.fn(async () => ({
      ...verifiedBackupResult(browserRevision),
      backup: {
        ...verifiedBackupResult(browserRevision).backup,
        integrity: "corrupt" as const,
      },
    }))
    const adapter = serverChoiceAdapter(log, serverRevision, browserRevision)

    await expect(
      loadStoredServerCanvasWithSafety({
        api,
        serverState: server,
        captureBrowser: async () => browser,
        adapter,
      })
    ).rejects.toMatchObject({ code: "browser-safety-backup-unverified" })
    expect(log).toContain("restore-server-pointer")
    expect(log).not.toContain("load-server")
  })
})

describe("CanvasBackupClientError", () => {
  it("does not leak opaque server details into its public message", () => {
    const error = new CanvasBackupClientError(
      "request-failed",
      "备份操作失败",
      500,
      false
    )
    expect(error).toMatchObject({
      code: "request-failed",
      message: "备份操作失败",
      status: 500,
    })
  })
})

function storedState(
  revision: string,
  canvas = preview.canvas,
  versions: readonly RuntimeImageVersion[] = []
) {
  return {
    format: "lhy-canvas-current-state" as const,
    schemaVersion: 1 as const,
    revision,
    updatedAt: "2026-08-12T08:00:00.000Z",
    canvas,
    versions: [...versions],
    graph: preview.graph,
  }
}

function verifiedBackupResult(revision: string) {
  return {
    outcome: "created" as const,
    backup: {
      id: "verified_backup",
      reason: "manual" as const,
      revision,
      integrity: "verified" as const,
      createdAt: "2026-08-12T08:00:00.000Z",
      bytes: 3,
      sha256: "d".repeat(64),
      fileName: "verified.zip",
    },
  }
}

function capturedWithRevision(revision: string) {
  return {
    browser: { canvas: preview.canvas, versions: [] },
    canvas: preview.canvas,
    versions: [],
    revision,
    isEmpty: false,
  }
}

function equalComparison(revision: string): UntouchedCanvasComparison {
  return {
    status: "equal",
    browserRevision: revision,
    serverRevision: revision,
    mutationsBlocked: false,
    importAllowed: true,
    choices: [],
  }
}

function serverChoiceAdapter(
  log: string[],
  serverRevision: string,
  browserRevision: string
) {
  let parseCount = 0
  let loaded: "server" | "browser" = "browser"
  return {
    parseCanvas: vi.fn(async () => {
      parseCount += 1
      const kind = parseCount === 1 ? "server" : "browser"
      log.push(`parse-${kind}`)
      return kind
    }),
    loadParsedCanvas: vi.fn(async (kind: "server" | "browser") => {
      loaded = kind
      log.push(`load-${kind}`)
    }),
    clearHistory: vi.fn(() => log.push("clear-history")),
    captureRevision: vi.fn(async () => {
      log.push(`capture-${loaded}-revision`)
      return loaded === "server" ? serverRevision : browserRevision
    }),
    rehydrateVersions: vi.fn(() => log.push(`rehydrate-${loaded}`)),
  }
}

describe("choosing which backup to fall back on", () => {
  const backup = (
    id: string,
    reason: "manual" | "automatic",
    integrity: string
  ) => ({ id, reason, integrity }) as never

  it("picks the first verified automatic backup in the given order", () => {
    // The caller supplies newest-first; this takes the first match rather than
    // sorting again, so a caller that hands over the wrong order restores the
    // wrong canvas.
    expect(
      latestVerifiedAutomaticBackup([
        backup("newest", "automatic", "verified"),
        backup("older", "automatic", "verified"),
      ])
    ).toMatchObject({ id: "newest" })
  })

  it("never falls back on a backup whose integrity did not verify", () => {
    expect(
      latestVerifiedAutomaticBackup([
        backup("corrupt", "automatic", "failed"),
        backup("good", "automatic", "verified"),
      ])
    ).toMatchObject({ id: "good" })
  })

  it("leaves manual backups alone", () => {
    // Manual backups and pre-restore safety copies are the user's to choose;
    // automatic rotation is the only pool this may pick from.
    expect(
      latestVerifiedAutomaticBackup([backup("manual-1", "manual", "verified")])
    ).toBeUndefined()
  })

  it("reports nothing rather than guessing when there is no candidate", () => {
    expect(latestVerifiedAutomaticBackup([])).toBeUndefined()
    expect(
      latestVerifiedAutomaticBackup([backup("a", "automatic", "unverified")])
    ).toBeUndefined()
  })
})

describe("scoping backup requests to a project", () => {
  it("tags every request with the project it belongs to", async () => {
    // Without the header the server falls back to the legacy paths, and one
    // project's backup would land in another's directory.
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ state: null, pendingRestore: null }))
    const client = createCanvasBackupApiClient({ fetcher, projectId: "project-a" })

    await client.getState()

    const [, init = {}] = fetcher.mock.calls[0]
    expect(new Headers(init.headers).get("x-lhy-canvas-project")).toBe("project-a")
  })

  it("sends no project header for the legacy canvas", async () => {
    // Legacy data lives at the old paths; a header would move it.
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ state: null, pendingRestore: null }))
    const client = createCanvasBackupApiClient({ fetcher, projectId: "legacy" })

    await client.getState()

    const [, init = {}] = fetcher.mock.calls[0]
    expect(new Headers(init.headers).get("x-lhy-canvas-project")).toBeNull()
  })

  it("refuses a project id that could reshape the request path", () => {
    for (const projectId of ["../escape", "Project-A", "a/b"]) {
      expect(() => createCanvasBackupApiClient({ projectId })).toThrow(CanvasBackupClientError)
    }
  })

  it("lists backups through the scoped fetcher", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ backups: [{ id: "backup-1" }] }))
    const client = createCanvasBackupApiClient({ fetcher, projectId: "project-a" })

    await expect(client.listBackups()).resolves.toMatchObject([{ id: "backup-1" }])
    const [, init = {}] = fetcher.mock.calls[0]
    expect(new Headers(init.headers).get("x-lhy-canvas-project")).toBe("project-a")
  })

  it("surfaces a typed error instead of an opaque failure", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ error: "备份不存在", code: "backup-missing" }, { status: 404 })
    )
    const client = createCanvasBackupApiClient({ fetcher })

    await expect(client.listBackups()).rejects.toBeInstanceOf(CanvasBackupClientError)
  })
})
