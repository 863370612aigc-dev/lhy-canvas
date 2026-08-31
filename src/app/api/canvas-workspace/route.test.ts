import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  cleanupAssetResolutionFixtures,
  createAssetResolutionFixture,
  createBrokenAssetDataRoot,
} from "../../../lib/canvas/asset-storage.test-support"

const state = vi.hoisted(() => ({
  workspacePath: "",
  configExists: true,
  configWrites: [] as string[],
  dialogStdout: "",
  dialogError: undefined as Error | undefined,
}))

vi.mock("node:child_process", () => {
  const execFile = vi.fn()
  Object.defineProperty(execFile, Symbol.for("nodejs.util.promisify.custom"), {
    value: async () => {
      if (state.dialogError) throw state.dialogError
      return { stdout: state.dialogStdout, stderr: "" }
    },
  })
  return { execFile }
})

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>()
  return {
    ...actual,
    readFile: vi.fn(async (path: Parameters<typeof actual.readFile>[0], ...args: unknown[]) => {
      if (String(path).endsWith(join(".asui-agent", "workspace.json"))) {
        if (!state.configExists) {
          throw Object.assign(new Error("missing config"), { code: "ENOENT" })
        }
        return JSON.stringify({ path: state.workspacePath })
      }
      return actual.readFile(
        path,
        ...(args as Parameters<typeof actual.readFile> extends [unknown, ...infer Rest]
          ? Rest
          : never)
      )
    }),
    writeFile: vi.fn(async (
      path: Parameters<typeof actual.writeFile>[0],
      data: Parameters<typeof actual.writeFile>[1],
      ...args: unknown[]
    ) => {
      if (String(path).endsWith(join(".asui-agent", "workspace.json"))) {
        state.configWrites.push(String(data))
        return
      }
      return actual.writeFile(
        path,
        data,
        ...(args as Parameters<typeof actual.writeFile> extends [unknown, unknown, ...infer Rest]
          ? Rest
          : never)
      )
    }),
  }
})

import { GET, POST } from "./route"

const roots: string[] = []
const originalPlatform = process.platform

function setPlatform(platform: NodeJS.Platform) {
  Object.defineProperty(process, "platform", {
    configurable: true,
    value: platform,
  })
}

afterEach(async () => {
  const actual = await vi.importActual<typeof import("node:fs/promises")>(
    "node:fs/promises"
  )
  await Promise.all(
    roots.splice(0).map((root) => actual.rm(root, { recursive: true, force: true }))
  )
  await cleanupAssetResolutionFixtures()
  delete process.env.LHY_CANVAS_DATA_DIR
  state.workspacePath = ""
  state.configExists = true
  state.configWrites.length = 0
  state.dialogStdout = ""
  state.dialogError = undefined
  setPlatform(originalPlatform)
})

describe("canvas workspace route", () => {
  it("keeps workspace status behavior with real private-first and legacy fallback reads", async () => {
    const actual = await vi.importActual<typeof import("node:fs/promises")>(
      "node:fs/promises"
    )
    state.workspacePath = await actual.mkdtemp(join(tmpdir(), "lhy-workspace-route-"))
    roots.push(state.workspacePath)
    const fixture = await createAssetResolutionFixture({
      privateBytes: Buffer.concat([
        Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=", "base64"),
        Buffer.from("workspace-private"),
      ]),
      legacyCollisionBytes: Buffer.from("legacy-collision"),
      legacyOnlyBytes: Buffer.concat([
        Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=", "base64"),
        Buffer.from("workspace-legacy"),
      ]),
      testName: "workspace-reader",
    })

    const status = await GET()
    const response = await POST(
      new Request("http://localhost/api/canvas-workspace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "write-asset",
          kind: "image",
          id: "private-image",
          src: fixture.privateUrl,
        }),
      })
    )
    const legacyResponse = await POST(
      new Request("http://localhost/api/canvas-workspace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "write-asset",
          kind: "image",
          id: "legacy-image",
          src: fixture.legacyOnlyUrl,
        }),
      })
    )

    expect(await status.json()).toMatchObject({
      configured: true,
      name: expect.any(String),
    })
    expect(response.status).toBe(200)
    expect(legacyResponse.status).toBe(200)
    await expect(
      actual.readFile(join(state.workspacePath, "images", "private-image.png"))
    ).resolves.toEqual(fixture.privateBytes)
    await expect(
      actual.readFile(join(state.workspacePath, "images", "legacy-image.png"))
    ).resolves.toEqual(fixture.legacyOnlyBytes)
  })

  it("redacts a broken private storage junction", async () => {
    const actual = await vi.importActual<typeof import("node:fs/promises")>(
      "node:fs/promises"
    )
    state.workspacePath = await actual.mkdtemp(join(tmpdir(), "lhy-workspace-error-"))
    roots.push(state.workspacePath)
    const dataRoot = await createBrokenAssetDataRoot("workspace-broken")

    const response = await POST(
      new Request("http://localhost/api/canvas-workspace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "write-asset",
          kind: "image",
          id: "broken",
          src: "/canvas-assets/missing.png",
        }),
      })
    )
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(text).not.toContain(dataRoot)
  })

  it("preserves the macOS server-dialog capability for a valid saved folder", async () => {
    const actual = await vi.importActual<typeof import("node:fs/promises")>(
      "node:fs/promises"
    )
    setPlatform("darwin")
    state.workspacePath = await actual.mkdtemp(join(tmpdir(), "lhy-workspace-macos-"))
    roots.push(state.workspacePath)

    const response = await GET()

    expect(await response.json()).toEqual({
      supported: true,
      configured: true,
      capability: "server-dialog",
      outcome: "configured",
      name: expect.any(String),
    })
  })

  it("uses the macOS server dialog and saves config only after a successful choice", async () => {
    const actual = await vi.importActual<typeof import("node:fs/promises")>(
      "node:fs/promises"
    )
    setPlatform("darwin")
    const selected = await actual.mkdtemp(join(tmpdir(), "lhy-workspace-mac-selected-"))
    roots.push(selected)
    state.configExists = false
    state.dialogStdout = `${selected}\n`

    const response = await POST(
      new Request("http://localhost/api/canvas-workspace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "choose" }),
      })
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      capability: "server-dialog",
      outcome: "configured",
      name: expect.any(String),
    })
    expect(state.configWrites).toHaveLength(1)
    expect(JSON.parse(state.configWrites[0] ?? "{}")).toEqual({ path: selected })
    await expect(actual.stat(join(selected, "images"))).resolves.toMatchObject({})
    await expect(actual.stat(join(selected, "videos"))).resolves.toMatchObject({})
    await expect(actual.stat(join(selected, "notes"))).resolves.toMatchObject({})
  })

  it("keeps the prior macOS config when the server dialog is cancelled", async () => {
    const actual = await vi.importActual<typeof import("node:fs/promises")>(
      "node:fs/promises"
    )
    setPlatform("darwin")
    state.workspacePath = await actual.mkdtemp(join(tmpdir(), "lhy-workspace-mac-prior-"))
    roots.push(state.workspacePath)
    state.dialogError = Object.assign(new Error("User canceled (-128)"), {
      name: "AbortError",
    })

    const response = await POST(
      new Request("http://localhost/api/canvas-workspace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "choose" }),
      })
    )
    const status = await GET()

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      capability: "server-dialog",
      outcome: "cancelled",
    })
    expect(state.configWrites).toHaveLength(0)
    expect(await status.json()).toMatchObject({
      configured: true,
      name: expect.any(String),
    })
  })

  it("does not report an invalid saved server config as configured", async () => {
    state.workspacePath = join(tmpdir(), "lhy-workspace-missing", "private-name")

    const response = await GET()
    const text = await response.text()
    const payload = JSON.parse(text) as Record<string, unknown>

    expect(payload).toMatchObject({
      configured: false,
      capability: "zip-only",
      outcome: "lost-permission",
    })
    expect(payload).not.toHaveProperty("name")
    expect(text).not.toContain(state.workspacePath)
  })

  it("reports zip-only on Windows and never opens a fake server picker", async () => {
    const actual = await vi.importActual<typeof import("node:fs/promises")>(
      "node:fs/promises"
    )
    setPlatform("win32")
    state.configExists = false
    const existing = await actual.mkdtemp(join(tmpdir(), "lhy-workspace-prior-"))
    roots.push(existing)

    const status = await GET()
    const choose = await POST(
      new Request("http://localhost/api/canvas-workspace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "choose" }),
      })
    )

    expect(await status.json()).toEqual({
      supported: false,
      configured: false,
      capability: "zip-only",
      outcome: "unsupported",
    })
    expect(choose.status).toBe(409)
    expect(await choose.json()).toMatchObject({
      capability: "zip-only",
      outcome: "unsupported",
    })
    expect(state.configWrites).toHaveLength(0)
    await expect(actual.stat(existing)).resolves.toMatchObject({})
  })
})
