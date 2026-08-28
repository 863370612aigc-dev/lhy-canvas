"use client"

import type { ImageVersion } from "./types"

export const CANVAS_WORKSPACE_CHANGED_EVENT = "asui:canvas-workspace-changed"
export const CANVAS_WORKSPACE_PERSISTENCE_ERROR_EVENT =
  "asui:canvas-workspace-persistence-error"

const DATABASE_NAME = "asui-canvas-workspace"
const DATABASE_VERSION = 1
const HANDLE_STORE = "handles"
const ACTIVE_HANDLE_KEY = "active-directory"

type WorkspacePermissionMode = "read" | "readwrite"

export type WorkspaceWritable = {
  write(data: Blob | string): Promise<void>
  close(): Promise<void>
}

export type WorkspaceFileHandle = {
  createWritable(): Promise<WorkspaceWritable>
}

export type WorkspaceDirectoryHandle = {
  kind: "directory"
  name: string
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<WorkspaceDirectoryHandle>
  getFileHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<WorkspaceFileHandle>
  queryPermission?(options?: { mode?: WorkspacePermissionMode }): Promise<PermissionState>
  requestPermission?(options?: { mode?: WorkspacePermissionMode }): Promise<PermissionState>
}

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    id?: string
    mode?: WorkspacePermissionMode
    startIn?: "desktop" | "documents" | "downloads" | "pictures" | "videos"
  }) => Promise<WorkspaceDirectoryHandle>
}

export type CanvasWorkspaceCapability =
  | "native-browser"
  | "server-dialog"
  | "zip-only"

export type CanvasWorkspaceOutcomeKind =
  | "configured"
  | "unconfigured"
  | "cancelled"
  | "permission-denied"
  | "lost-permission"
  | "unsupported"
  | "error"

export type CanvasWorkspaceOutcome = {
  supported: boolean
  capability: CanvasWorkspaceCapability
  outcome: CanvasWorkspaceOutcomeKind
  name?: string
  permission: PermissionState | "unsupported" | "unselected"
  message?: string
}

export type CanvasWorkspaceInfo = CanvasWorkspaceOutcome

type ServerWorkspaceInfo = {
  supported?: boolean
  configured?: boolean
  capability?: CanvasWorkspaceCapability
  outcome?: CanvasWorkspaceOutcomeKind | "saved"
  name?: string
  error?: string
}

export type CanvasWorkspacePersistenceErrorCode =
  | "save-failed"
  | "lost-permission"

export type CanvasWorkspacePersistenceErrorDetail = {
  code: CanvasWorkspacePersistenceErrorCode
  message: string
}

let cachedHandle: WorkspaceDirectoryHandle | undefined
let databasePromise: Promise<IDBDatabase> | undefined
let lastPersistenceError:
  | (CanvasWorkspacePersistenceErrorDetail & { reportedAt: number })
  | undefined

const PERSISTENCE_ERROR_DEDUPE_MS = 5_200

const OUTCOME_MESSAGES: Partial<Record<CanvasWorkspaceOutcomeKind, string>> = {
  cancelled: "已取消选择，原工作空间未更改",
  "permission-denied": "未获得文件夹读写权限，原工作空间未更改",
  "lost-permission": "工作空间权限已失效，请重新选择文件夹",
  unsupported: "当前环境不支持文件夹直连，请使用 ZIP 导入或导出",
  error: "工作空间选择失败，请重试",
}

function workspaceWindow() {
  return typeof window === "undefined" ? undefined : (window as DirectoryPickerWindow)
}

function openDatabase() {
  if (databasePromise) return databasePromise
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(HANDLE_STORE)) {
        request.result.createObjectStore(HANDLE_STORE)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error("无法读取工作空间配置"))
  })
  return databasePromise
}

async function readStoredHandle() {
  if (cachedHandle) return cachedHandle
  if (!workspaceWindow() || !globalThis.indexedDB) return undefined
  const database = await openDatabase()
  cachedHandle = await new Promise<WorkspaceDirectoryHandle | undefined>(
    (resolve, reject) => {
      const request = database
        .transaction(HANDLE_STORE, "readonly")
        .objectStore(HANDLE_STORE)
        .get(ACTIVE_HANDLE_KEY)
      request.onsuccess = () => resolve(request.result as WorkspaceDirectoryHandle | undefined)
      request.onerror = () => reject(request.error)
    }
  )
  return cachedHandle
}

async function storeHandle(handle: WorkspaceDirectoryHandle) {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const request = database
      .transaction(HANDLE_STORE, "readwrite")
      .objectStore(HANDLE_STORE)
      .put(handle, ACTIVE_HANDLE_KEY)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  })
  cachedHandle = handle
}

async function readPermission(handle: WorkspaceDirectoryHandle) {
  if (!handle.queryPermission) return "granted" as PermissionState
  return handle.queryPermission({ mode: "readwrite" })
}

export function isCanvasWorkspaceSupported() {
  return nativeWorkspaceSupported()
}

function nativeWorkspaceSupported() {
  return Boolean(workspaceWindow()?.showDirectoryPicker && globalThis.indexedDB)
}

async function serverWorkspaceInfo() {
  const response = await fetch("/api/canvas-workspace", { cache: "no-store" })
  const payload = (await response.json().catch(() => ({}))) as ServerWorkspaceInfo
  if (!response.ok) throw new Error(payload.error ?? "无法读取本地工作空间")
  return payload
}

function outcome(
  capability: CanvasWorkspaceCapability,
  outcomeKind: CanvasWorkspaceOutcomeKind,
  values: Partial<Omit<CanvasWorkspaceOutcome, "capability" | "outcome">> = {}
): CanvasWorkspaceOutcome {
  return {
    supported: capability !== "zip-only",
    capability,
    outcome: outcomeKind,
    permission:
      outcomeKind === "configured"
        ? "granted"
        : outcomeKind === "permission-denied" || outcomeKind === "lost-permission"
          ? "denied"
          : capability === "zip-only"
            ? "unsupported"
            : "unselected",
    message: OUTCOME_MESSAGES[outcomeKind],
    ...values,
  }
}

function normalizedServerOutcome(server: ServerWorkspaceInfo): CanvasWorkspaceOutcome {
  const capability =
    server.capability ?? (server.supported ? "server-dialog" : "zip-only")
  if (server.configured) {
    return outcome(capability, "configured", { name: server.name })
  }
  const outcomeKind =
    server.outcome === "saved" || !server.outcome
      ? server.supported
        ? "unconfigured"
        : "unsupported"
      : server.outcome
  return outcome(capability, outcomeKind, {
    message: server.error ?? OUTCOME_MESSAGES[outcomeKind],
  })
}

function pickerFailure(error: unknown): CanvasWorkspaceOutcome {
  const name = error instanceof Error ? error.name : ""
  if (name === "AbortError") {
    return outcome("native-browser", "cancelled")
  }
  if (name === "NotAllowedError" || name === "SecurityError") {
    return outcome("native-browser", "permission-denied")
  }
  return outcome("native-browser", "error")
}

export async function getCanvasWorkspaceInfo(): Promise<CanvasWorkspaceInfo> {
  if (nativeWorkspaceSupported()) {
    try {
      const handle = await readStoredHandle()
      if (!handle) return outcome("native-browser", "unconfigured")
      const permission = await readPermission(handle)
      if (permission === "granted") {
        return outcome("native-browser", "configured", {
          name: handle.name,
          permission,
        })
      }
      return outcome("native-browser", "lost-permission", {
        name: handle.name,
        permission,
      })
    } catch {
      return outcome("native-browser", "error", {
        message: "无法读取已保存的工作空间权限",
      })
    }
  }
  try {
    return normalizedServerOutcome(await serverWorkspaceInfo())
  } catch {
    return outcome("zip-only", "error", {
      message: "无法读取本地工作空间状态，请使用 ZIP 导入或导出",
    })
  }
}

export async function chooseCanvasWorkspace(): Promise<CanvasWorkspaceOutcome> {
  const picker = workspaceWindow()?.showDirectoryPicker
  if (picker && globalThis.indexedDB) {
    try {
      const handle = await picker({
        id: "asui-canvas-workspace",
        mode: "readwrite",
        startIn: "documents",
      })
      let permission = await readPermission(handle)
      if (permission !== "granted") {
        permission =
          (await handle.requestPermission?.({ mode: "readwrite" })) ?? permission
      }
      if (permission !== "granted") {
        return outcome("native-browser", "permission-denied", { permission })
      }
      await storeHandle(handle)
      window.dispatchEvent(new CustomEvent(CANVAS_WORKSPACE_CHANGED_EVENT))
      return outcome("native-browser", "configured", {
        name: handle.name,
        permission,
      })
    } catch (error) {
      return pickerFailure(error)
    }
  }

  try {
    const server = normalizedServerOutcome(await serverWorkspaceInfo())
    if (server.capability !== "server-dialog" || !server.supported) {
      return outcome("zip-only", "unsupported", { name: server.name })
    }
    const response = await fetch("/api/canvas-workspace", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "choose" }),
    })
    const payload = (await response.json().catch(() => ({}))) as ServerWorkspaceInfo
    if (!response.ok || !payload.configured) {
      const result = normalizedServerOutcome({
        ...payload,
        supported: true,
        capability: "server-dialog",
      })
      return result.outcome === "unconfigured"
        ? outcome("server-dialog", "error")
        : result
    }
    window.dispatchEvent(new CustomEvent(CANVAS_WORKSPACE_CHANGED_EVENT))
    return outcome("server-dialog", "configured", { name: payload.name })
  } catch {
    return outcome("zip-only", "error", {
      message: "工作空间选择失败，请使用 ZIP 导入或导出",
    })
  }
}

export function notifyCanvasWorkspacePersistenceError(
  code: CanvasWorkspacePersistenceErrorCode
) {
  if (!workspaceWindow()) return false
  const detail: CanvasWorkspacePersistenceErrorDetail = {
    code,
    message:
      code === "lost-permission"
        ? "工作空间权限已失效，请重新选择文件夹"
        : "画布未能保存到工作空间，请检查文件夹权限后重试",
  }
  const now = Date.now()
  if (
    lastPersistenceError?.code === detail.code &&
    lastPersistenceError.message === detail.message &&
    now - lastPersistenceError.reportedAt < PERSISTENCE_ERROR_DEDUPE_MS
  ) {
    return false
  }
  lastPersistenceError = { ...detail, reportedAt: now }
  window.dispatchEvent(
    new CustomEvent<CanvasWorkspacePersistenceErrorDetail>(
      CANVAS_WORKSPACE_PERSISTENCE_ERROR_EVENT,
      { detail }
    )
  )
  return true
}

export function safeWorkspaceFileName(value: string, fallback: string) {
  const normalized = value
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96)
  return normalized || fallback
}

export function workspaceExtensionForMimeType(mimeType: string) {
  const normalized = mimeType.split(";")[0].trim().toLowerCase()
  if (normalized === "image/jpeg") return "jpg"
  if (normalized === "image/webp") return "webp"
  if (normalized === "image/svg+xml") return "svg"
  if (normalized === "video/webm") return "webm"
  if (normalized.startsWith("video/")) return "mp4"
  return "png"
}

export async function writeWorkspaceFileToHandle(
  root: WorkspaceDirectoryHandle,
  directories: string[],
  fileName: string,
  data: Blob | string
) {
  let directory = root
  for (const part of directories) {
    directory = await directory.getDirectoryHandle(
      safeWorkspaceFileName(part, "assets"),
      { create: true }
    )
  }
  const file = await directory.getFileHandle(
    safeWorkspaceFileName(fileName, "untitled"),
    { create: true }
  )
  const writable = await file.createWritable()
  await writable.write(data)
  await writable.close()
}

type NativeWorkspaceAccess =
  | { state: "not-native" }
  | { state: "unconfigured" }
  | { state: "lost-permission" }
  | { state: "configured"; handle: WorkspaceDirectoryHandle }

type WorkspaceWriteOutcome =
  | { outcome: "saved" }
  | { outcome: "unconfigured" }
  | { outcome: "lost-permission" }
  | { outcome: "error" }

async function nativeWorkspaceAccess(): Promise<NativeWorkspaceAccess> {
  if (!nativeWorkspaceSupported()) return { state: "not-native" }
  const handle = await readStoredHandle()
  if (!handle) return { state: "unconfigured" }
  if ((await readPermission(handle)) !== "granted") {
    return { state: "lost-permission" }
  }
  return { state: "configured", handle }
}

async function postWorkspaceWrite(input: Record<string, unknown>): Promise<WorkspaceWriteOutcome> {
  try {
    const response = await fetch("/api/canvas-workspace", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    })
    const payload = (await response.json().catch(() => ({}))) as ServerWorkspaceInfo
    if (response.ok) return { outcome: "saved" }
    if (payload.outcome === "lost-permission") {
      return { outcome: "lost-permission" }
    }
    if (
      response.status === 409 &&
      (payload.outcome === "unconfigured" || payload.outcome === "unsupported")
    ) {
      return { outcome: "unconfigured" }
    }
    return { outcome: "error" }
  } catch {
    return { outcome: "error" }
  }
}

async function writeCanvasWorkspaceFileOutcome(
  directories: string[],
  fileName: string,
  data: Blob | string
): Promise<WorkspaceWriteOutcome> {
  try {
    const access = await nativeWorkspaceAccess()
    if (access.state === "configured") {
      await writeWorkspaceFileToHandle(access.handle, directories, fileName, data)
      return { outcome: "saved" }
    }
    if (access.state === "lost-permission") return { outcome: "lost-permission" }
    if (access.state === "unconfigured" || typeof data !== "string") {
      return { outcome: "unconfigured" }
    }
    return postWorkspaceWrite({
      action: "write-text",
      directories,
      fileName,
      content: data,
    })
  } catch {
    return { outcome: "error" }
  }
}

export async function writeCanvasWorkspaceFile(
  directories: string[],
  fileName: string,
  data: Blob | string
) {
  const result = await writeCanvasWorkspaceFileOutcome(directories, fileName, data)
  if (result.outcome === "error") throw new Error("工作空间文件保存失败")
  if (result.outcome === "lost-permission") {
    throw new Error("工作空间权限已失效")
  }
  return result.outcome === "saved"
}

const WORKSPACE_PROJECT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/

export function workspaceProjectDirectories(
  projectId: string,
  ...directories: string[]
) {
  if (projectId === "legacy") return directories
  if (!WORKSPACE_PROJECT_ID_PATTERN.test(projectId)) {
    throw new Error("项目 ID 无效")
  }
  return ["projects", projectId, ...directories]
}

export async function persistCanvasDocumentToWorkspace(
  content: string,
  projectId = "legacy"
) {
  const result = await writeCanvasWorkspaceFileOutcome(
    workspaceProjectDirectories(projectId),
    "canvas.tldr",
    content
  )
  if (result.outcome === "error") {
    notifyCanvasWorkspacePersistenceError("save-failed")
  } else if (result.outcome === "lost-permission") {
    notifyCanvasWorkspacePersistenceError("lost-permission")
  }
  return result.outcome === "saved"
}

export async function persistCanvasTextToWorkspace(
  id: string,
  title: string,
  content: string,
  projectId = "legacy"
) {
  const fileName = `${safeWorkspaceFileName(`${id}-${title}`, "canvas-note")}.md`
  return writeCanvasWorkspaceFile(
    workspaceProjectDirectories(projectId, "notes"),
    fileName,
    `# ${title}\n\n${content.trim()}\n`
  )
}

async function sourceBlob(src: string) {
  const response = await fetch(src)
  if (!response.ok) throw new Error(`资产读取失败：${response.status}`)
  return response.blob()
}

export async function persistImageVersionToWorkspace(version: ImageVersion) {
  const access = await nativeWorkspaceAccess()
  if (access.state === "configured") {
    const blob = await sourceBlob(version.src)
    const extension = workspaceExtensionForMimeType(blob.type)
    const fileName = `${safeWorkspaceFileName(version.versionId, "image")}.${extension}`
    await writeWorkspaceFileToHandle(access.handle, ["images"], fileName, blob)
    return true
  }
  if (access.state === "lost-permission") throw new Error("工作空间权限已失效")
  if (access.state === "unconfigured") return false
  const result = await postWorkspaceWrite({
      action: "write-asset",
      kind: "image",
      id: version.versionId,
      src: version.src,
  })
  if (result.outcome === "error") throw new Error("工作空间图片保存失败")
  if (result.outcome === "lost-permission") throw new Error("工作空间权限已失效")
  return result.outcome === "saved"
}

export async function persistVideoToWorkspace(src: string, id: string) {
  const access = await nativeWorkspaceAccess()
  if (access.state === "configured") {
    const blob = await sourceBlob(src)
    const extension = workspaceExtensionForMimeType(blob.type || "video/mp4")
    const fileName = `${safeWorkspaceFileName(id, "video")}.${extension}`
    await writeWorkspaceFileToHandle(access.handle, ["videos"], fileName, blob)
    return true
  }
  if (access.state === "lost-permission") throw new Error("工作空间权限已失效")
  if (access.state === "unconfigured") return false
  const result = await postWorkspaceWrite({
    action: "write-asset",
    kind: "video",
    id,
    src,
  })
  if (result.outcome === "error") throw new Error("工作空间视频保存失败")
  if (result.outcome === "lost-permission") throw new Error("工作空间权限已失效")
  return result.outcome === "saved"
}
