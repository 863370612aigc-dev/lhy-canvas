import type { RuntimeImageVersion } from "@/lib/canvas-backup/schema"
import type {
  StoredCanvasBackupIntegrity,
  StoredCanvasBackupSummary,
} from "@/lib/canvas-backup/store"
import type {
  StoredCurrentCanvasState,
  UntouchedCanvasComparison,
} from "@/lib/canvas-backup/current-state"
import type { RestoreJournal } from "@/lib/canvas-backup/restore-contract"
import type {
  CanvasRestorePayload,
  CanvasRestorePreview,
} from "@/lib/canvas-backup/restore-types"
import {
  attachRuntimeVersionsToDocument,
  buildVersionGraph,
  computeCanvasRevision,
  normalizeDocumentScopeCanvas,
  rehydrateRuntimeVersions,
  type CanvasDocument,
} from "@/lib/canvas-backup/version-graph"

export type { CanvasRestorePreview }

export type CanvasBootState =
  | "hydrating"
  | "comparing"
  | "conflict"
  | "ready"
  | "restore-pending"

export type BrowserOwnedAssetPayload = {
  readonly url: string
  readonly mimeType:
    | "image/png"
    | "image/jpeg"
    | "image/gif"
    | "image/webp"
    | "image/avif"
    | "video/mp4"
    | "video/webm"
  readonly bytesBase64: string
}

export type BrowserCanvasPayload = {
  readonly canvas: CanvasDocument
  readonly versions: readonly RuntimeImageVersion[]
  readonly browserOwnedAssets?: readonly BrowserOwnedAssetPayload[]
}

export type CapturedBrowserCanvas = {
  readonly browser: BrowserCanvasPayload
  readonly canvas: CanvasDocument
  readonly versions: readonly RuntimeImageVersion[]
  /**
   * This is exact for canonical content-addressed documents (including every
   * server restore payload). New blob/data documents receive their authoritative
   * revision from the state API after server-side asset materialization.
   */
  readonly revision: string
  readonly isEmpty: boolean
}

export type CanvasCaptureStore = {
  serialize(scope: "document"): Record<string, unknown>
  schema: { serialize(): unknown }
}

export type CanvasCaptureEditor = {
  store: CanvasCaptureStore
}

export type BlobAssetBytes = {
  readonly bytes: Uint8Array
  readonly mimeType: string
}

export type CaptureBrowserCanvasOptions = {
  readonly readBlobUrl?: (url: string) => Promise<BlobAssetBytes>
}

export class CanvasBackupClientError extends Error {
  readonly code: string
  readonly status: number
  readonly retryable: boolean

  constructor(
    code: string,
    message: string,
    status = 500,
    retryable = status === 409 || status === 423 || status >= 500
  ) {
    super(message)
    this.name = "CanvasBackupClientError"
    this.code = code
    this.status = status
    this.retryable = retryable
  }
}

export class CanvasRestoreRolledBackError extends CanvasBackupClientError {
  readonly cause: unknown

  constructor(cause: unknown) {
    super(
      "restore-rolled-back",
      "恢复校验未通过，已回滚到恢复前画布",
      409,
      true
    )
    this.name = "CanvasRestoreRolledBackError"
    this.cause = cause
  }
}

export type CreateBackupResult =
  | { readonly outcome: "created"; readonly backup: StoredCanvasBackupSummary }
  | { readonly outcome: "deduplicated"; readonly backup: StoredCanvasBackupSummary }
  | {
      readonly outcome: "coalesced"
      readonly backup: StoredCanvasBackupSummary
      readonly pendingRevision: string
      readonly nextEligibleAt: string
    }

export type DownloadedCanvasBackup = {
  readonly blob: Blob
  readonly fileName: string
}

export type CanvasBackupApiClient = {
  getState(): Promise<{
    state: StoredCurrentCanvasState | null
    pendingRestore: RestoreJournal | null
  }>
  compare(browser: BrowserCanvasPayload | null): Promise<UntouchedCanvasComparison>
  publish(input: {
    browser: BrowserCanvasPayload
    baseRevision: string | null
    acknowledgement?: "browser-new" | "browser-wins" | "restore"
  }): Promise<StoredCurrentCanvasState>
  listBackups(verify?: boolean): Promise<readonly StoredCanvasBackupSummary[]>
  createBackup(
    reason: "manual" | "automatic" | "pre-restore",
    expectedRevision?: string
  ): Promise<CreateBackupResult>
  downloadBackup(backupId: string): Promise<DownloadedCanvasBackup>
  previewStored(input: {
    backupId: string
    browserBaseRevision: string
    browserSafetyBackupId?: string
  }): Promise<CanvasRestorePreview>
  previewUpload(input: {
    file: File
    browserBaseRevision: string
    browserSafetyBackupId?: string
    signal?: AbortSignal
  }): Promise<CanvasRestorePreview>
  getPendingRestore(): Promise<RestoreJournal | null>
  commitRestore(input: {
    token: string
    serverBaseRevision: string
    browserBaseRevision: string
    preRestoreBackupId: string
  }): Promise<{ restore: CanvasRestorePayload }>
  continueRestore(journalId: string): Promise<{ restore: CanvasRestorePayload }>
  rollbackRestore(journalId: string): Promise<{ restore: CanvasRestorePayload }>
  markBrowserImported(input: {
    journalId: string
    revision: string
  }): Promise<{ journal: RestoreJournal }>
  verifyRestore(input: {
    journalId: string
    revision: string
  }): Promise<{ journal: RestoreJournal }>
}

const SUPPORTED_BROWSER_MIMES = new Set<BrowserOwnedAssetPayload["mimeType"]>([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "video/mp4",
  "video/webm",
])

export async function captureBrowserCanvas(
  editor: CanvasCaptureEditor,
  runtimeVersions?: readonly RuntimeImageVersion[],
  options: CaptureBrowserCanvasOptions = {}
): Promise<CapturedBrowserCanvas> {
  const serialized = editor.store.serialize("document")
  const raw = normalizeDocumentScopeCanvas({
    tldrawFileFormatVersion: 1,
    schema: editor.store.schema.serialize(),
    records: Object.values(serialized),
  })
  const versions = runtimeVersions ?? rehydrateRuntimeVersions(raw)
  const canvas = attachRuntimeVersionsToDocument(raw, versions)
  const canonicalVersions = rehydrateRuntimeVersions(canvas)
  const graph = buildVersionGraph(canvas, canonicalVersions)
  const revision = computeCanvasRevision(canvas, graph)
  const browserOwnedAssets = await collectBrowserOwnedAssets(
    canvas,
    canonicalVersions,
    options.readBlobUrl ?? readBlobUrl
  )
  const isEmpty = !canvas.records.some((record) =>
    record.typeName === "shape" ||
    record.typeName === "asset" ||
    record.typeName === "binding"
  )

  return {
    canvas,
    versions: canonicalVersions,
    revision,
    isEmpty,
    browser: {
      canvas,
      versions: canonicalVersions,
      ...(browserOwnedAssets.length > 0 ? { browserOwnedAssets } : {}),
    },
  }
}

async function collectBrowserOwnedAssets(
  canvas: CanvasDocument,
  versions: readonly RuntimeImageVersion[],
  read: (url: string) => Promise<BlobAssetBytes>
) {
  const sources = new Set<string>(versions.map(({ src }) => src))
  for (const record of canvas.records) {
    if (record.typeName !== "asset") continue
    const props = isRecord(record.props) ? record.props : undefined
    if (typeof props?.src === "string") sources.add(props.src)
  }

  const result: BrowserOwnedAssetPayload[] = []
  for (const source of [...sources].sort(compareOrdinal)) {
    if (/^data:/i.test(source)) {
      if (!/^data:(?:image|video)\//i.test(source)) unresolvedRemoteAsset()
      continue
    }
    if (source.startsWith("/canvas-assets/")) {
      validateBrowserCanvasAssetUrl(source)
      continue
    }
    if (!/^blob:/i.test(source)) unresolvedRemoteAsset()

    const resolved = await read(source)
    const mimeType = normalizeMime(resolved.mimeType)
    if (mimeType === "image/svg+xml") {
      throw new CanvasBackupClientError(
        "requires-rasterization",
        "此画布包含需要先栅格化的 SVG，备份尚未完成",
        422,
        false
      )
    }
    if (!SUPPORTED_BROWSER_MIMES.has(mimeType as BrowserOwnedAssetPayload["mimeType"])) {
      throw new CanvasBackupClientError(
        "asset-mime-unsupported",
        "画布包含不支持的本地媒体格式",
        422,
        false
      )
    }
    result.push({
      url: source,
      mimeType: mimeType as BrowserOwnedAssetPayload["mimeType"],
      bytesBase64: bytesToBase64(resolved.bytes),
    })
  }
  return result
}

async function readBlobUrl(url: string): Promise<BlobAssetBytes> {
  if (!/^blob:/i.test(url)) unresolvedRemoteAsset()
  let response: Response
  try {
    response = await fetch(url, { cache: "no-store" })
  } catch {
    throw new CanvasBackupClientError(
      "browser-asset-unavailable",
      "浏览器中的本地媒体已失效，请重新导入后再备份",
      422,
      false
    )
  }
  if (!response.ok) {
    throw new CanvasBackupClientError(
      "browser-asset-unavailable",
      "浏览器中的本地媒体已失效，请重新导入后再备份",
      422,
      false
    )
  }
  const blob = await response.blob()
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    mimeType: blob.type || response.headers.get("content-type") || "",
  }
}

function unresolvedRemoteAsset(): never {
  throw new CanvasBackupClientError(
    "unresolved-remote-asset",
    "画布包含无法安全打包的远程媒体，请先保存为本地资产",
    422,
    false
  )
}

const WINDOWS_RESERVED_ASSET_NAME =
  /^(?:CON|PRN|AUX|NUL|CLOCK\$|COM(?:[1-9]|[\u00B9\u00B2\u00B3])|LPT(?:[1-9]|[\u00B9\u00B2\u00B3]))(?:\..*)?$/i
const WINDOWS_INVALID_ASSET_CHARACTER = /[\u0000-\u001f\u007f:<>"|?*]/

function validateBrowserCanvasAssetUrl(input: string) {
  const prefix = "/canvas-assets/"
  const encodedName = input.slice(prefix.length)
  if (
    !encodedName ||
    encodedName.includes("/") ||
    encodedName.includes("?") ||
    encodedName.includes("#")
  ) {
    unresolvedRemoteAsset()
  }
  let name: string
  try {
    name = decodeURIComponent(encodedName)
  } catch {
    unresolvedRemoteAsset()
  }
  if (
    name.length > 255 ||
    name.normalize("NFC") !== name ||
    name === "." ||
    name === ".." ||
    name.includes("/") ||
    name.includes("\\") ||
    name.endsWith(".") ||
    name.endsWith(" ") ||
    WINDOWS_INVALID_ASSET_CHARACTER.test(name) ||
    WINDOWS_RESERVED_ASSET_NAME.test(name)
  ) {
    unresolvedRemoteAsset()
  }
}

export function createCanvasBackupApiClient(
  options: { readonly fetcher?: typeof fetch; readonly projectId?: string } = {}
): CanvasBackupApiClient {
  const fetcher = options.fetcher ?? fetch
  const projectId = options.projectId === "legacy" ? "" : options.projectId?.trim() ?? ""
  if (projectId && !/^[a-z0-9][a-z0-9_-]{0,127}$/.test(projectId)) {
    throw new CanvasBackupClientError("invalid-project-id", "项目标识无效", 400, false)
  }
  const scopedFetcher: typeof fetch = (input, init = {}) => {
    const headers = new Headers(init.headers)
    if (projectId) headers.set("x-lhy-canvas-project", projectId)
    return fetcher(input, { ...init, headers })
  }
  const json = <T>(url: string, init?: RequestInit) => requestJson<T>(scopedFetcher, url, init)

  return {
    async getState() {
      return json("/api/canvas-backups/state", { cache: "no-store" })
    },
    async compare(browser) {
      const payload = await json<{ comparison: UntouchedCanvasComparison }>(
        "/api/canvas-backups/state",
        jsonInit("PUT", { action: "compare", browser })
      )
      return payload.comparison
    },
    async publish(input) {
      const payload = await json<{ state: StoredCurrentCanvasState }>(
        "/api/canvas-backups/state",
        jsonInit("PUT", { action: "publish", ...input })
      )
      return payload.state
    },
    async listBackups(verify = true) {
      const payload = await json<{ backups: StoredCanvasBackupSummary[] }>(
        `/api/canvas-backups?verify=${verify ? "true" : "false"}`,
        { cache: "no-store" }
      )
      return payload.backups
    },
    async createBackup(reason, expectedRevision) {
      const payload = await json<{ result: CreateBackupResult }>(
        "/api/canvas-backups",
        jsonInit("POST", {
          reason,
          ...(expectedRevision ? { expectedRevision } : {}),
        })
      )
      return payload.result
    },
    async downloadBackup(backupId) {
      assertSafeId(backupId)
      const response = await scopedFetcher(
        `/api/canvas-backups/${encodeURIComponent(backupId)}?download=1`,
        { cache: "no-store" }
      )
      if (!response.ok) throw await responseError(response)
      return {
        blob: await response.blob(),
        fileName: safeDownloadName(response.headers.get("content-disposition")),
      }
    },
    async previewStored(input) {
      const payload = await json<{ preview: CanvasRestorePreview }>(
        "/api/canvas-backups/preview",
        jsonInit("POST", { source: "stored", ...input })
      )
      return payload.preview
    },
    async previewUpload(input) {
      const form = new FormData()
      form.append("archive", input.file, input.file.name)
      form.append("browserBaseRevision", input.browserBaseRevision)
      if (input.browserSafetyBackupId) {
        form.append("browserSafetyBackupId", input.browserSafetyBackupId)
      }
      const payload = await json<{ preview: CanvasRestorePreview }>(
        "/api/canvas-backups/preview",
        { method: "POST", body: form, signal: input.signal }
      )
      return payload.preview
    },
    async getPendingRestore() {
      const payload = await json<{ pending: RestoreJournal | null }>(
        "/api/canvas-backups/restore",
        { cache: "no-store" }
      )
      return payload.pending
    },
    commitRestore(input) {
      return json("/api/canvas-backups/restore", jsonInit("POST", {
        action: "commit",
        ...input,
      }))
    },
    continueRestore(journalId) {
      return json("/api/canvas-backups/restore", jsonInit("POST", {
        action: "continue",
        journalId,
      }))
    },
    rollbackRestore(journalId) {
      return json("/api/canvas-backups/restore", jsonInit("POST", {
        action: "rollback",
        journalId,
      }))
    },
    markBrowserImported(input) {
      return json("/api/canvas-backups/restore", jsonInit("POST", {
        action: "browser-imported",
        ...input,
      }))
    },
    verifyRestore(input) {
      return json("/api/canvas-backups/restore", jsonInit("POST", {
        action: "verify",
        ...input,
      }))
    },
  }
}

export const canvasBackupApiClient = createCanvasBackupApiClient()

export type CanvasBootResolution = {
  readonly state: "ready" | "conflict" | "restore-pending"
  readonly capture: CapturedBrowserCanvas
  readonly serverState: StoredCurrentCanvasState | null
  readonly comparison: UntouchedCanvasComparison | null
  readonly pendingRestore: RestoreJournal | null
}

export async function runGuardedCanvasBoot(input: {
  readonly api: CanvasBackupApiClient
  readonly capture: () => Promise<CapturedBrowserCanvas>
  readonly isCurrent: () => boolean
  readonly onVersions?: (versions: readonly RuntimeImageVersion[]) => void
  readonly onState?: (state: CanvasBootState) => void
  readonly onResolved: (
    resolution: CanvasBootResolution
  ) => Promise<void> | void
  readonly onError: (error: unknown) => Promise<void> | void
}) {
  try {
    const resolution = await resolveCanvasBoot({
      api: input.api,
      capture: input.capture,
      onVersions: (versions) => {
        if (input.isCurrent()) input.onVersions?.(versions)
      },
      onState: (state) => {
        if (input.isCurrent()) input.onState?.(state)
      },
    })
    if (input.isCurrent()) await input.onResolved(resolution)
    return input.isCurrent() ? resolution : null
  } catch (error) {
    if (input.isCurrent()) await input.onError(error)
    return null
  }
}

export async function resolveCanvasBoot(input: {
  readonly api: CanvasBackupApiClient
  readonly capture: () => Promise<CapturedBrowserCanvas>
  readonly onVersions?: (versions: readonly RuntimeImageVersion[]) => void
  readonly onState?: (state: CanvasBootState) => void
}): Promise<CanvasBootResolution> {
  // Capture happens before the first state request so no mount migration,
  // listener, save, or recovery decision can alter the browser candidate.
  const captured = await input.capture()
  input.onVersions?.(captured.versions)
  input.onState?.("comparing")
  const status = await input.api.getState()
  if (status.pendingRestore) {
    input.onState?.("restore-pending")
    return {
      state: "restore-pending",
      capture: captured,
      serverState: status.state,
      comparison: null,
      pendingRestore: status.pendingRestore,
    }
  }

  const comparison = await input.api.compare(
    captured.isEmpty ? null : captured.browser
  )
  if (comparison.status === "browser-new") {
    try {
      const published = await input.api.publish({
        browser: captured.browser,
        baseRevision: null,
        acknowledgement: "browser-new",
      })
      if (published.revision !== comparison.browserRevision) {
        throw new CanvasBackupClientError(
          "server-revision-mismatch",
          "浏览器画布首次同步后的版本校验失败",
          409,
          true
        )
      }
      const synchronized: UntouchedCanvasComparison = {
        status: "equal",
        browserRevision: published.revision,
        serverRevision: published.revision,
        mutationsBlocked: false,
        importAllowed: true,
        choices: [],
      }
      input.onState?.("ready")
      return {
        state: "ready",
        capture: captured,
        serverState: published,
        comparison: synchronized,
        pendingRestore: null,
      }
    } catch {
      input.onState?.("conflict")
      return {
        state: "conflict",
        capture: captured,
        serverState: status.state,
        comparison,
        pendingRestore: null,
      }
    }
  }
  const state =
    comparison.status === "conflict"
      ? "conflict"
      : "ready"
  input.onState?.(state)
  return {
    state,
    capture: captured,
    serverState: status.state,
    comparison,
    pendingRestore: null,
  }
}

export async function createCurrentCanvasManualBackup(input: {
  readonly api: CanvasBackupApiClient
  readonly capture: () => Promise<CapturedBrowserCanvas>
  readonly getServerRevision: () => string | null
  readonly getAcknowledgement?: () =>
    | "browser-new"
    | "browser-wins"
    | "restore"
    | undefined
  readonly onPublished: (state: StoredCurrentCanvasState) => void
  readonly saveDownload?: (download: DownloadedCanvasBackup) => void
  readonly signal?: AbortSignal
  readonly isCurrent?: () => boolean
}) {
  const isCurrent = input.isCurrent ?? (() => true)
  requireCurrentOperation(isCurrent, input.signal)
  const captured = await input.capture()
  requireCurrentOperation(isCurrent, input.signal)

  let revision = input.getServerRevision()
  if (
    revision !== captured.revision ||
    (captured.browser.browserOwnedAssets?.length ?? 0) > 0
  ) {
    const state = await input.api.publish({
      browser: captured.browser,
      baseRevision: revision,
      acknowledgement: input.getAcknowledgement?.(),
    })
    if (!isCurrent()) requireCurrentOperation(isCurrent)
    revision = state.revision
    input.onPublished(state)
    throwIfAborted(input.signal)
  }
  if (!revision) {
    throw new CanvasBackupClientError(
      "current-canvas-unavailable",
      "当前画布尚未保存，无法创建备份",
      409,
      true
    )
  }

  const result = await input.api.createBackup("manual", revision)
  requireCurrentOperation(isCurrent, input.signal)
  if (
    result.backup.integrity !== "verified" ||
    result.backup.revision !== revision
  ) {
    throw new CanvasBackupClientError(
      "manual-backup-unverified",
      "手动备份未通过完整性校验",
      422,
      true
    )
  }
  const download = await input.api.downloadBackup(result.backup.id)
  requireCurrentOperation(isCurrent, input.signal)
  ;(input.saveDownload ?? triggerCanvasBackupDownload)(download)
  return result.backup
}

export async function persistReadyCanvasWorkspace(input: {
  readonly capture: () => Promise<CapturedBrowserCanvas>
  readonly isCurrent: () => boolean
  readonly persist: (canvasJson: string) => Promise<unknown> | unknown
  readonly onError?: (error: unknown) => void
}) {
  if (!input.isCurrent()) return false
  try {
    const captured = await input.capture()
    if (!input.isCurrent()) return false
    await input.persist(JSON.stringify(captured.canvas))
    return input.isCurrent()
  } catch (error) {
    if (input.isCurrent()) input.onError?.(error)
    return false
  }
}

export async function publishReadyCanvasMirror(input: {
  readonly api: CanvasBackupApiClient
  readonly capture: () => Promise<CapturedBrowserCanvas>
  readonly isCurrent: () => boolean
  readonly getServerRevision: () => string | null
  readonly getAcknowledgement: () =>
    | "browser-new"
    | "browser-wins"
    | "restore"
    | undefined
  readonly onPublished: (state: StoredCurrentCanvasState) => void
  readonly onBackupError?: (error: unknown) => void
}) {
  if (!input.isCurrent()) return null
  let captured: CapturedBrowserCanvas
  try {
    captured = await input.capture()
    if (!input.isCurrent()) return null
    const state = await input.api.publish({
      browser: captured.browser,
      baseRevision: input.getServerRevision(),
      acknowledgement: input.getAcknowledgement(),
    })
    if (!input.isCurrent()) return null
    input.onPublished(state)
    if (!input.isCurrent()) return state
    try {
      await input.api.createBackup("automatic", state.revision)
    } catch (error) {
      if (input.isCurrent()) input.onBackupError?.(error)
    }
    return state
  } catch (error) {
    if (!input.isCurrent()) return null
    throw error
  }
}

export type CanvasRestoreAdapter<Parsed = unknown> = {
  parseCanvas(canvas: CanvasDocument): Promise<Parsed> | Parsed
  loadParsedCanvas(parsed: Parsed): Promise<void> | void
  clearHistory(): void
  captureRevision(): Promise<string>
  rehydrateVersions(canvas: CanvasDocument): void
}

export async function loadStoredServerCanvasIntoEmptyBrowser<Parsed>(input: {
  readonly api: CanvasBackupApiClient
  readonly serverState: StoredCurrentCanvasState
  readonly adapter: CanvasRestoreAdapter<Parsed>
}) {
  const parsedServer = await input.adapter.parseCanvas(input.serverState.canvas)
  await input.adapter.loadParsedCanvas(parsedServer)
  input.adapter.clearHistory()
  input.adapter.rehydrateVersions(input.serverState.canvas)
  const revision = await input.adapter.captureRevision()
  if (revision !== input.serverState.revision) {
    throw new CanvasBackupClientError(
      "server-revision-mismatch",
      "本机安全副本载入后校验失败",
      409,
      true
    )
  }
  return { revision }
}

export async function loadStoredServerCanvasWithSafety<Parsed>(input: {
  readonly api: CanvasBackupApiClient
  readonly serverState: StoredCurrentCanvasState
  readonly captureBrowser: () => Promise<CapturedBrowserCanvas>
  readonly adapter: CanvasRestoreAdapter<Parsed>
}) {
  const { api, serverState, captureBrowser, adapter } = input
  // Both candidates must parse before the first server-side mutation. This
  // keeps an editor migration/parser failure from stranding the server pointer.
  const parsedServer = await adapter.parseCanvas(serverState.canvas)
  const capturedBrowser = await captureBrowser()
  const parsedBrowser = await adapter.parseCanvas(capturedBrowser.canvas)

  let browserState: StoredCurrentCanvasState | null = null
  let serverPointerRestored = false
  try {
    browserState = await api.publish({
      browser: capturedBrowser.browser,
      baseRevision: serverState.revision,
      acknowledgement: "browser-wins",
    })
    const safety = await api.createBackup("pre-restore", browserState.revision)
    if (
      safety.backup.integrity !== "verified" ||
      safety.backup.revision !== browserState.revision
    ) {
      throw new CanvasBackupClientError(
        "browser-safety-backup-unverified",
        "浏览器画布安全副本未通过完整性校验",
        422,
        true
      )
    }

    const restoredServer = await api.publish({
      browser: {
        canvas: serverState.canvas,
        versions: serverState.versions,
      },
      baseRevision: browserState.revision,
      acknowledgement: "browser-wins",
    })
    if (restoredServer.revision !== serverState.revision) {
      throw new CanvasBackupClientError(
        "server-revision-mismatch",
        "本机安全副本版本校验失败",
        409,
        true
      )
    }
    serverPointerRestored = true

    try {
      await adapter.loadParsedCanvas(parsedServer)
      adapter.clearHistory()
      adapter.rehydrateVersions(serverState.canvas)
      const revision = await adapter.captureRevision()
      if (revision !== serverState.revision) {
        throw new CanvasBackupClientError(
          "server-revision-mismatch",
          "本机安全副本载入后校验失败",
          409,
          true
        )
      }
      return {
        revision,
        safetyBackup: safety.backup,
      }
    } catch (error) {
      await adapter.loadParsedCanvas(parsedBrowser)
      adapter.clearHistory()
      adapter.rehydrateVersions(capturedBrowser.canvas)
      throw error
    }
  } catch (error) {
    if (browserState && !serverPointerRestored) {
      try {
        const restored = await api.publish({
          browser: {
            canvas: serverState.canvas,
            versions: serverState.versions,
          },
          baseRevision: browserState.revision,
          acknowledgement: "browser-wins",
        })
        if (restored.revision !== serverState.revision) throw new Error()
      } catch {
        throw new CanvasBackupClientError(
          "server-recovery-pending",
          "安全副本操作未完成，请重试使用本机画布",
          423,
          true
        )
      }
    }
    throw error
  }
}

export async function executeCanvasRestore<Parsed>(input: {
  readonly api: CanvasBackupApiClient
  readonly preview: CanvasRestorePreview
  readonly adapter: CanvasRestoreAdapter<Parsed>
  readonly signal?: AbortSignal
  readonly onProgress?: (phase: RestoreClientProgress) => void
}) {
  const { api, preview, adapter, signal, onProgress } = input
  onProgress?.("parsing")
  // This parse is intentionally the first side effect-capable step. A bad
  // document cannot create a backup or commit a restore journal.
  const parsedTarget = await adapter.parseCanvas(preview.canvas)
  throwIfAborted(signal)

  onProgress?.("safety-backup")
  const safety = await api.createBackup(
    "pre-restore",
    preview.browserBaseRevision
  )
  throwIfAborted(signal)

  let committed: CanvasRestorePayload | undefined
  try {
    onProgress?.("committing")
    committed = (
      await api.commitRestore({
        token: preview.token,
        serverBaseRevision: preview.serverBaseRevision,
        browserBaseRevision: preview.browserBaseRevision,
        preRestoreBackupId: safety.backup.id,
      })
    ).restore
    onProgress?.("loading")
    await applyParsedRestore(committed, parsedTarget, adapter, api)
    onProgress?.("verified")
    return committed
  } catch (error) {
    if (!committed) throw error
    try {
      onProgress?.("rolling-back")
      const rollback = (await api.rollbackRestore(committed.journal.id)).restore
      const parsedRollback = await adapter.parseCanvas(rollback.canvas)
      await applyParsedRestore(rollback, parsedRollback, adapter, api)
      throw new CanvasRestoreRolledBackError(error)
    } catch (rollbackError) {
      if (rollbackError instanceof CanvasRestoreRolledBackError) throw rollbackError
      throw new CanvasBackupClientError(
        "restore-pending",
        "恢复尚未完成，请在恢复门中继续或回滚",
        423,
        true
      )
    }
  }
}

export async function resumeCanvasRestore<Parsed>(input: {
  readonly api: CanvasBackupApiClient
  readonly journalId: string
  readonly action: "continue" | "rollback"
  readonly adapter: CanvasRestoreAdapter<Parsed>
  readonly onProgress?: (phase: RestoreClientProgress) => void
}) {
  const { api, journalId, action, adapter, onProgress } = input
  onProgress?.(action === "rollback" ? "rolling-back" : "committing")
  const payload = (
    action === "continue"
      ? await api.continueRestore(journalId)
      : await api.rollbackRestore(journalId)
  ).restore
  try {
    const parsed = await adapter.parseCanvas(payload.canvas)
    onProgress?.("loading")
    await applyParsedRestore(payload, parsed, adapter, api)
    onProgress?.("verified")
    return payload
  } catch (error) {
    if (action === "rollback") {
      throw new CanvasBackupClientError(
        "restore-pending",
        "回滚尚未完成，请重试",
        423,
        true
      )
    }
    const rollback = (await api.rollbackRestore(journalId)).restore
    const parsedRollback = await adapter.parseCanvas(rollback.canvas)
    await applyParsedRestore(rollback, parsedRollback, adapter, api)
    throw new CanvasRestoreRolledBackError(error)
  }
}

export type RestoreClientProgress =
  | "parsing"
  | "safety-backup"
  | "committing"
  | "loading"
  | "rolling-back"
  | "verified"

async function applyParsedRestore<Parsed>(
  payload: CanvasRestorePayload,
  parsed: Parsed,
  adapter: CanvasRestoreAdapter<Parsed>,
  api: CanvasBackupApiClient
) {
  await adapter.loadParsedCanvas(parsed)
  adapter.clearHistory()
  adapter.rehydrateVersions(payload.canvas)
  const revision = await adapter.captureRevision()
  if (revision !== payload.revision) {
    throw new CanvasBackupClientError(
      "restore-verification-mismatch",
      "浏览器画布与目标备份不一致",
      409,
      true
    )
  }
  if (payload.journal.phase === "server-committed") {
    await api.markBrowserImported({
      journalId: payload.journal.id,
      revision,
    })
  }
  await api.verifyRestore({ journalId: payload.journal.id, revision })
}

export function triggerCanvasBackupDownload(download: DownloadedCanvasBackup) {
  const url = URL.createObjectURL(download.blob)
  try {
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = download.fileName
    anchor.rel = "noopener"
    anchor.click()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

export function latestVerifiedAutomaticBackup(
  backups: readonly StoredCanvasBackupSummary[]
) {
  return backups.find(
    (backup) =>
      backup.reason === "automatic" &&
      (backup.integrity as StoredCanvasBackupIntegrity) === "verified"
  )
}

async function requestJson<T>(
  fetcher: typeof fetch,
  url: string,
  init?: RequestInit
): Promise<T> {
  let response: Response
  try {
    response = await fetcher(url, { ...init, cache: init?.cache ?? "no-store" })
  } catch (error) {
    if (isAbortError(error)) throw error
    throw new CanvasBackupClientError(
      "network-unavailable",
      "无法连接本机画布备份服务",
      503,
      true
    )
  }
  if (!response.ok) throw await responseError(response)
  try {
    return (await response.json()) as T
  } catch {
    throw new CanvasBackupClientError(
      "invalid-response",
      "本机画布备份服务返回了无效响应",
      502,
      true
    )
  }
}

async function responseError(response: Response) {
  let body: unknown
  try {
    body = await response.json()
  } catch {
    body = undefined
  }
  const payload = isRecord(body) ? body : undefined
  const code =
    typeof payload?.code === "string" && /^[a-z0-9-]{1,80}$/.test(payload.code)
      ? payload.code
      : "request-failed"
  const fallback = response.status === 423
    ? "画布恢复尚未完成"
    : response.status === 409
      ? "画布版本已变化，请刷新后重试"
      : "备份操作失败"
  const message = safeServerMessage(payload?.error, fallback)
  return new CanvasBackupClientError(code, message, response.status)
}

function safeServerMessage(value: unknown, fallback: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 240) return fallback
  const unsafe =
    /(?:[A-Za-z]:\\|\\\\|\/Users\/|\/home\/|api[_-]?key|appsecret|bearer\s|token[=:])/i
  return unsafe.test(value) ? fallback : value
}

function jsonInit(method: "POST" | "PUT", body: unknown): RequestInit {
  return {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }
}

function assertSafeId(input: string) {
  if (!/^[a-z0-9][a-z0-9_-]{0,127}$/.test(input)) {
    throw new CanvasBackupClientError(
      "invalid-backup-id",
      "备份标识无效",
      400,
      false
    )
  }
}

function safeDownloadName(contentDisposition: string | null) {
  const match = /filename="([A-Za-z0-9._ -]{1,180})"/i.exec(
    contentDisposition ?? ""
  )
  const candidate = match?.[1]?.trim()
  return candidate && candidate.toLowerCase().endsWith(".zip")
    ? candidate
    : "LHY-Canvas-backup.zip"
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = ""
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

function normalizeMime(input: string) {
  return input.split(";", 1)[0].trim().toLowerCase()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function compareOrdinal(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("The operation was aborted", "AbortError")
}

function requireCurrentOperation(
  isCurrent: () => boolean,
  signal?: AbortSignal
) {
  throwIfAborted(signal)
  if (!isCurrent()) {
    throw new CanvasBackupClientError(
      "canvas-operation-stale",
      "画布状态已变化，请重试",
      409,
      true
    )
  }
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError"
}
