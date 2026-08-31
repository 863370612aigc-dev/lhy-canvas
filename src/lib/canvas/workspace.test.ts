import { afterEach, describe, expect, it, vi } from "vitest"

import {
  CANVAS_WORKSPACE_CHANGED_EVENT,
  CANVAS_WORKSPACE_PERSISTENCE_ERROR_EVENT,
  safeWorkspaceFileName,
  workspaceProjectDirectories,
  workspaceExtensionForMimeType,
  writeWorkspaceFileToHandle,
  type WorkspaceDirectoryHandle,
  type WorkspaceWritable,
} from "./workspace"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
})

class MemoryWritable implements WorkspaceWritable {
  constructor(private readonly commit: (value: Blob | string) => void) {}
  private value: Blob | string = ""

  async write(data: Blob | string) {
    this.value = data
  }

  async close() {
    this.commit(this.value)
  }
}

class MemoryDirectory implements WorkspaceDirectoryHandle {
  readonly kind = "directory" as const
  readonly directories = new Map<string, MemoryDirectory>()
  readonly files = new Map<string, Blob | string>()

  constructor(readonly name: string) {}

  async getDirectoryHandle(name: string) {
    const existing = this.directories.get(name)
    if (existing) return existing
    const created = new MemoryDirectory(name)
    this.directories.set(name, created)
    return created
  }

  async getFileHandle(name: string) {
    return {
      createWritable: async () =>
        new MemoryWritable((value) => this.files.set(name, value)),
    }
  }
}

function permissionHandle(
  name: string,
  queryPermission: PermissionState = "granted",
  requestPermission: PermissionState = queryPermission
): WorkspaceDirectoryHandle {
  return {
    kind: "directory",
    name,
    getDirectoryHandle: vi.fn(),
    getFileHandle: vi.fn(),
    queryPermission: vi.fn(async () => queryPermission),
    requestPermission: vi.fn(async () => requestPermission),
  }
}

function asyncRequest<T>(result: T) {
  const request: {
    result: T
    onsuccess?: () => void
    onerror?: () => void
    onupgradeneeded?: () => void
    error?: Error
  } = { result }
  queueMicrotask(() => request.onsuccess?.())
  return request
}

function installNativeBrowser(options: {
  picker: () => Promise<WorkspaceDirectoryHandle>
  storedHandle?: WorkspaceDirectoryHandle
}) {
  let storedHandle = options.storedHandle
  const store = {
    get: vi.fn(() => asyncRequest(storedHandle)),
    put: vi.fn((handle: WorkspaceDirectoryHandle) => {
      storedHandle = handle
      return asyncRequest(undefined)
    }),
  }
  const database = {
    objectStoreNames: { contains: () => true },
    transaction: vi.fn(() => ({ objectStore: () => store })),
  }
  const browserWindow = Object.assign(new EventTarget(), {
    showDirectoryPicker: vi.fn(options.picker),
  })
  vi.stubGlobal("window", browserWindow)
  vi.stubGlobal("indexedDB", {
    open: vi.fn(() => asyncRequest(database)),
  })
  return {
    browserWindow,
    getStoredHandle: () => storedHandle,
  }
}

describe("canvas workspace", () => {
  it("isolates project workspace files while preserving the legacy root", () => {
    expect(workspaceProjectDirectories("legacy", "notes")).toEqual(["notes"])
    expect(workspaceProjectDirectories("project-a", "notes")).toEqual([
      "projects",
      "project-a",
      "notes",
    ])
    expect(() => workspaceProjectDirectories("../escape", "notes")).toThrow(
      "项目 ID 无效"
    )
  })

  it("normalizes unsafe file names without losing readable labels", () => {
    expect(safeWorkspaceFileName('任务 01: "春日/封面"', "note")).toBe(
      "任务-01-春日-封面"
    )
  })

  it("maps image and video MIME types to stable extensions", () => {
    expect(workspaceExtensionForMimeType("image/jpeg; charset=binary")).toBe("jpg")
    expect(workspaceExtensionForMimeType("image/svg+xml")).toBe("svg")
    expect(workspaceExtensionForMimeType("video/webm")).toBe("webm")
    expect(workspaceExtensionForMimeType("video/mp4")).toBe("mp4")
  })

  it("creates nested asset directories and writes the requested file", async () => {
    const root = new MemoryDirectory("workspace")
    await writeWorkspaceFileToHandle(
      root,
      ["generated assets", "images"],
      "result:01.png",
      "png-data"
    )

    const assets = root.directories.get("generated-assets")
    const images = assets?.directories.get("images")
    expect(images?.files.get("result-01.png")).toBe("png-data")
  })

  it("prioritizes the native browser picker and persists the granted handle", async () => {
    vi.resetModules()
    const selected = permissionHandle("中文 工作空间")
    const browser = installNativeBrowser({ picker: async () => selected })
    const fetchMock = vi.fn(() => {
      throw new Error("server picker must not be called")
    })
    vi.stubGlobal("fetch", fetchMock)
    const workspace = await import("./workspace")
    const changes = vi.fn()
    browser.browserWindow.addEventListener(CANVAS_WORKSPACE_CHANGED_EVENT, changes)

    const outcome = await workspace.chooseCanvasWorkspace()

    expect(outcome).toMatchObject({
      capability: "native-browser",
      outcome: "configured",
      name: "中文 工作空间",
      permission: "granted",
    })
    expect(browser.getStoredHandle()).toBe(selected)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(changes).toHaveBeenCalledTimes(1)
  })

  it("returns a typed cancellation and keeps the prior native handle", async () => {
    vi.resetModules()
    const previous = permissionHandle("已有工作空间")
    const cancelled = new Error("cancelled")
    cancelled.name = "AbortError"
    const browser = installNativeBrowser({
      storedHandle: previous,
      picker: async () => Promise.reject(cancelled),
    })
    const workspace = await import("./workspace")

    const outcome = await workspace.chooseCanvasWorkspace()
    const current = await workspace.getCanvasWorkspaceInfo()

    expect(outcome).toMatchObject({
      capability: "native-browser",
      outcome: "cancelled",
    })
    expect(browser.getStoredHandle()).toBe(previous)
    expect(current).toMatchObject({
      outcome: "configured",
      name: "已有工作空间",
    })
  })

  it("returns permission-denied without replacing the prior native handle", async () => {
    vi.resetModules()
    const previous = permissionHandle("已有工作空间")
    const denied = permissionHandle("拒绝的工作空间", "prompt", "denied")
    const browser = installNativeBrowser({
      storedHandle: previous,
      picker: async () => denied,
    })
    const workspace = await import("./workspace")

    const outcome = await workspace.chooseCanvasWorkspace()

    expect(outcome).toMatchObject({
      capability: "native-browser",
      outcome: "permission-denied",
      permission: "denied",
    })
    expect(browser.getStoredHandle()).toBe(previous)
  })

  it("reports a saved handle with revoked permission as lost-permission", async () => {
    vi.resetModules()
    installNativeBrowser({
      storedHandle: permissionHandle("失效工作空间", "denied"),
      picker: async () => permissionHandle("unused"),
    })
    const workspace = await import("./workspace")

    await expect(workspace.getCanvasWorkspaceInfo()).resolves.toMatchObject({
      capability: "native-browser",
      outcome: "lost-permission",
      name: "失效工作空间",
      permission: "denied",
    })
  })

  it("uses an accurate zip-only outcome when no browser or server picker exists", async () => {
    vi.resetModules()
    vi.stubGlobal("window", new EventTarget())
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          supported: false,
          configured: false,
          capability: "zip-only",
          outcome: "unsupported",
        })
      )
    )
    const workspace = await import("./workspace")

    const outcome = await workspace.chooseCanvasWorkspace()

    expect(workspace.isCanvasWorkspaceSupported()).toBe(false)
    expect(outcome).toMatchObject({
      capability: "zip-only",
      outcome: "unsupported",
      permission: "unsupported",
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(vi.mocked(fetch).mock.calls[0]?.[1]).toMatchObject({ cache: "no-store" })
  })

  it("distinguishes an unavailable status service from unsupported capability", async () => {
    vi.resetModules()
    vi.stubGlobal("window", new EventTarget())
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))))
    const workspace = await import("./workspace")

    await expect(workspace.getCanvasWorkspaceInfo()).resolves.toMatchObject({
      capability: "zip-only",
      outcome: "error",
      permission: "unsupported",
      message: "无法读取本地工作空间状态，请使用 ZIP 导入或导出",
    })
  })

  it("returns a typed picker error without erasing the previous handle", async () => {
    vi.resetModules()
    const previous = permissionHandle("已有工作空间")
    const browser = installNativeBrowser({
      storedHandle: previous,
      picker: async () => Promise.reject(new Error("picker crashed")),
    })
    const workspace = await import("./workspace")

    const outcome = await workspace.chooseCanvasWorkspace()

    expect(outcome).toMatchObject({
      capability: "native-browser",
      outcome: "error",
    })
    expect(outcome.message).toBe("工作空间选择失败，请重试")
    expect(browser.getStoredHandle()).toBe(previous)
  })

  it("surfaces and de-duplicates canvas persistence failures", async () => {
    vi.resetModules()
    const browserWindow = new EventTarget()
    vi.stubGlobal("window", browserWindow)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { outcome: "error", error: "磁盘不可写" },
          { status: 500 }
        )
      )
    )
    const workspace = await import("./workspace")
    const errors = vi.fn()
    browserWindow.addEventListener(
      CANVAS_WORKSPACE_PERSISTENCE_ERROR_EVENT,
      errors
    )

    await workspace.persistCanvasDocumentToWorkspace("canvas-1")
    await workspace.persistCanvasDocumentToWorkspace("canvas-2")

    expect(errors).toHaveBeenCalledTimes(1)
    expect((errors.mock.calls[0]?.[0] as CustomEvent).detail).toMatchObject({
      code: "save-failed",
      message: "画布未能保存到工作空间，请检查文件夹权限后重试",
    })
  })
})

describe("persisting canvas data to the workspace", () => {
  it("writes the canvas document into the project's own directory", async () => {
    const directory = new MemoryDirectory("workspace")
    Object.assign(directory, {
      queryPermission: async () => "granted" as PermissionState,
      requestPermission: async () => "granted" as PermissionState,
    })
    installNativeBrowser({
      picker: async () => directory,
      storedHandle: directory as unknown as WorkspaceDirectoryHandle,
    })
    const { persistCanvasDocumentToWorkspace } = await import("./workspace")

    expect(await persistCanvasDocumentToWorkspace("<canvas/>", "project-a")).toBe(true)
    const projects = directory.directories.get("projects")
    expect(projects?.directories.get("project-a")?.files.get("canvas.tldr")).toBe("<canvas/>")
  })

  it("keeps the legacy canvas at the workspace root", async () => {
    // Existing workspaces have canvas.tldr directly at the top level; moving it
    // would orphan the file the user already has.
    const directory = new MemoryDirectory("workspace")
    Object.assign(directory, {
      queryPermission: async () => "granted" as PermissionState,
      requestPermission: async () => "granted" as PermissionState,
    })
    installNativeBrowser({
      picker: async () => directory,
      storedHandle: directory as unknown as WorkspaceDirectoryHandle,
    })
    const { persistCanvasDocumentToWorkspace } = await import("./workspace")

    await persistCanvasDocumentToWorkspace("<legacy/>")
    expect(directory.files.get("canvas.tldr")).toBe("<legacy/>")
    expect(directory.directories.get("projects")).toBeUndefined()
  })

  it("announces a save failure rather than failing silently", async () => {
    // The canvas keeps running after a failed write; the user only learns the
    // workspace copy is stale if something says so.
    const directory = new MemoryDirectory("workspace")
    Object.assign(directory, {
      queryPermission: async () => "granted" as PermissionState,
      requestPermission: async () => "granted" as PermissionState,
      getDirectoryHandle: async () => {
        throw new Error("disk full")
      },
    })
    installNativeBrowser({
      picker: async () => directory,
      storedHandle: directory as unknown as WorkspaceDirectoryHandle,
    })
    const { persistCanvasDocumentToWorkspace, CANVAS_WORKSPACE_PERSISTENCE_ERROR_EVENT: errorEvent } =
      await import("./workspace")

    const reported: string[] = []
    window.addEventListener(errorEvent, (event) => {
      reported.push((event as CustomEvent<{ code: string }>).detail.code)
    })

    expect(await persistCanvasDocumentToWorkspace("<canvas/>", "project-a")).toBe(false)
    expect(reported).toContain("save-failed")
  })

  it("names a note file from its id and title, safely", async () => {
    const directory = new MemoryDirectory("workspace")
    Object.assign(directory, {
      queryPermission: async () => "granted" as PermissionState,
      requestPermission: async () => "granted" as PermissionState,
    })
    installNativeBrowser({
      picker: async () => directory,
      storedHandle: directory as unknown as WorkspaceDirectoryHandle,
    })
    const { persistCanvasTextToWorkspace } = await import("./workspace")

    await persistCanvasTextToWorkspace("note-1", "标题/带 * 非法字符", "正文", "project-a")
    const notes = directory.directories.get("projects")?.directories.get("project-a")
      ?.directories.get("notes")
    const [name, body] = [...(notes?.files.entries() ?? [])][0] ?? []

    expect(name).toMatch(/^note-1-.*\.md$/)
    expect(name).not.toMatch(/[/*]/)
    expect(body).toBe("# 标题/带 * 非法字符\n\n正文\n")
  })

  it("refuses to write under an invalid project id", async () => {
    // The id becomes a directory name; anything unvetted could escape the
    // workspace the user actually granted.
    const { workspaceProjectDirectories } = await import("./workspace")
    for (const id of ["../escape", "a/b", ""]) {
      expect(() => workspaceProjectDirectories(id, "notes")).toThrow()
    }
  })

  it("reports nothing saved when no workspace has been chosen", async () => {
    installNativeBrowser({
      picker: async () => new MemoryDirectory("unused") as unknown as WorkspaceDirectoryHandle,
    })
    vi.stubGlobal("fetch", vi.fn())
    const { persistImageVersionToWorkspace } = await import("./workspace")

    expect(
      await persistImageVersionToWorkspace({
        versionId: "version-1",
        prompt: "一只猫",
        src: "https://example.test/a.png",
        width: 8,
        height: 8,
        createdAt: "2026-08-30T10:00:00.000Z",
      })
    ).toBe(false)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("raises revoked permission instead of dropping the image", async () => {
    const directory = permissionHandle("workspace", "denied", "denied")
    installNativeBrowser({ picker: async () => directory, storedHandle: directory })
    const { persistImageVersionToWorkspace } = await import("./workspace")

    await expect(
      persistImageVersionToWorkspace({
        versionId: "version-1",
        prompt: "一只猫",
        src: "https://example.test/a.png",
        width: 8,
        height: 8,
        createdAt: "2026-08-30T10:00:00.000Z",
      })
    ).rejects.toThrow(/权限/)
  })

  it("stores an image under the extension its blob actually reports", async () => {
    // The version id says nothing about the encoding; a JPEG saved as .png
    // would open wrong in whatever tool the user takes it to.
    const directory = new MemoryDirectory("workspace")
    Object.assign(directory, {
      queryPermission: async () => "granted" as PermissionState,
      requestPermission: async () => "granted" as PermissionState,
    })
    installNativeBrowser({
      picker: async () => directory,
      storedHandle: directory as unknown as WorkspaceDirectoryHandle,
    })
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Blob(["x"], { type: "image/jpeg" }), { status: 200 }))
    )
    const { persistImageVersionToWorkspace } = await import("./workspace")

    await persistImageVersionToWorkspace({
      versionId: "version-1",
      prompt: "一只猫",
      src: "https://example.test/a.jpg",
      width: 8,
      height: 8,
      createdAt: "2026-08-30T10:00:00.000Z",
    })

    expect([...(directory.directories.get("images")?.files.keys() ?? [])]).toEqual([
      "version-1.jpg",
    ])
  })

  it("defaults a video with no reported type to mp4", async () => {
    const directory = new MemoryDirectory("workspace")
    Object.assign(directory, {
      queryPermission: async () => "granted" as PermissionState,
      requestPermission: async () => "granted" as PermissionState,
    })
    installNativeBrowser({
      picker: async () => directory,
      storedHandle: directory as unknown as WorkspaceDirectoryHandle,
    })
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Blob(["x"]), { status: 200 }))
    )
    const { persistVideoToWorkspace } = await import("./workspace")

    await persistVideoToWorkspace("https://example.test/a.mp4", "clip-1")
    expect([...(directory.directories.get("videos")?.files.keys() ?? [])]).toEqual(["clip-1.mp4"])
  })
})
