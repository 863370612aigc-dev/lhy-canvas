import { execFile } from "node:child_process"
import { constants } from "node:fs"
import { access, mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { basename, isAbsolute, join, resolve } from "node:path"
import { promisify } from "node:util"

import { z } from "zod"

import { readCanvasAssetUrl } from "../../../lib/canvas/asset-storage"
import { validateJsonSameOriginWrite } from "@/lib/server/request-security"

export const runtime = "nodejs"

const execFileAsync = promisify(execFile)
const configPath = () => join(process.cwd(), ".asui-agent", "workspace.json")

const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("choose") }).strict(),
  z.object({
    action: z.literal("write-text"),
    directories: z.array(z.enum(["notes"])).max(1),
    fileName: z.string().trim().min(1).max(120),
    content: z.string().max(10_000_000),
  }).strict(),
  z.object({
    action: z.literal("write-asset"),
    kind: z.enum(["image", "video"]),
    id: z.string().trim().min(1).max(160),
    src: z.string().trim().min(1).max(2_000_000),
  }).strict(),
])

type WorkspaceConfig = { path: string }
type ServerWorkspaceCapability = "server-dialog" | "zip-only"
type SavedWorkspaceConfig =
  | { state: "missing" }
  | { state: "lost-permission" }
  | { state: "configured"; path: string }

const workspaceConfigSchema = z.object({ path: z.string().trim().min(1) }).strict()

function safeFilePart(value: string, fallback: string) {
  return (
    value
      .normalize("NFKC")
      .replace(/[^a-zA-Z0-9._\u3400-\u9fff-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 100) || fallback
  )
}

async function readConfig(): Promise<WorkspaceConfig | undefined> {
  try {
    const parsed = workspaceConfigSchema.safeParse(
      JSON.parse(await readFile(configPath(), "utf8"))
    )
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

async function validatedConfig(): Promise<SavedWorkspaceConfig> {
  const config = await readConfig()
  if (!config) return { state: "missing" }
  if (!isAbsolute(config.path)) return { state: "lost-permission" }
  try {
    const details = await stat(config.path)
    if (!details.isDirectory()) return { state: "lost-permission" }
    await access(config.path, constants.R_OK | constants.W_OK)
    return { state: "configured", path: config.path }
  } catch {
    return { state: "lost-permission" }
  }
}

function serverCapability(): ServerWorkspaceCapability {
  return process.platform === "darwin" ? "server-dialog" : "zip-only"
}

async function saveConfig(path: string) {
  await mkdir(join(process.cwd(), ".asui-agent"), { recursive: true })
  await writeFile(configPath(), `${JSON.stringify({ path }, null, 2)}\n`, "utf8")
}

async function chooseDirectory() {
  if (process.platform !== "darwin") {
    throw new Error("当前本地文件夹选择兜底仅支持 macOS")
  }
  const { stdout } = await execFileAsync("/usr/bin/osascript", [
    "-e",
    'POSIX path of (choose folder with prompt "选择 LHY 无限画布工作空间")',
  ])
  const selected = stdout.trim()
  if (!selected) throw Object.assign(new Error("没有选择工作空间文件夹"), {
    name: "AbortError",
  })
  const path = resolve(selected)
  await mkdir(path, { recursive: true })
  await Promise.all([
    mkdir(join(path, "images"), { recursive: true }),
    mkdir(join(path, "videos"), { recursive: true }),
    mkdir(join(path, "notes"), { recursive: true }),
  ])
  await saveConfig(path)
  return path
}

function parseDataUrl(src: string) {
  const match = /^data:([^,]*),([\s\S]*)$/.exec(src)
  if (!match) return undefined
  const metadata = match[1] || "application/octet-stream"
  const mimeType = metadata.split(";")[0] || "application/octet-stream"
  const base64 = metadata.toLowerCase().includes(";base64")
  return {
    bytes: base64
      ? Buffer.from(match[2], "base64")
      : Buffer.from(decodeURIComponent(match[2])),
    mimeType,
  }
}

async function readWorkspaceAsset(src: string) {
  const data = parseDataUrl(src)
  if (data) return data
  if (src.startsWith("/canvas-assets/")) {
    const asset = await readCanvasAssetUrl(src)
    return { bytes: asset.bytes, mimeType: asset.mimeType }
  }
  if (!/^https?:\/\//i.test(src)) throw new Error("不支持的工作空间资产来源")
  const response = await fetch(src)
  if (!response.ok) throw new Error(`工作空间资产下载失败：${response.status}`)
  return {
    bytes: Buffer.from(await response.arrayBuffer()),
    mimeType: response.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream",
  }
}

function extensionForAsset(kind: "image" | "video", mimeType: string) {
  const normalized = mimeType.toLowerCase()
  if (normalized.includes("jpeg") || normalized === "jpg") return "jpg"
  if (normalized.includes("webp")) return "webp"
  if (normalized.includes("svg")) return "svg"
  if (normalized.includes("webm")) return "webm"
  return kind === "video" ? "mp4" : "png"
}

export async function GET() {
  const capability = serverCapability()
  const config = await validatedConfig()
  if (config.state === "configured") {
    return Response.json({
      supported: capability === "server-dialog",
      configured: true,
      capability,
      outcome: "configured",
      name: basename(config.path),
    })
  }
  if (config.state === "lost-permission") {
    return Response.json({
      supported: capability === "server-dialog",
      configured: false,
      capability,
      outcome: "lost-permission",
    })
  }
  return Response.json({
    supported: capability === "server-dialog",
    configured: false,
    capability,
    outcome: capability === "server-dialog" ? "unconfigured" : "unsupported",
  })
}

export async function POST(request: Request) {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected

  try {
    const input = requestSchema.parse(await request.json())
    if (input.action === "choose") {
      if (serverCapability() !== "server-dialog") {
        return Response.json(
          {
            supported: false,
            configured: false,
            capability: "zip-only",
            outcome: "unsupported",
            error: "当前系统不提供服务器文件夹选择，请使用浏览器文件夹选择或 ZIP 导入导出",
          },
          { status: 409 }
        )
      }
      const path = await chooseDirectory()
      return Response.json({
        supported: true,
        configured: true,
        capability: "server-dialog",
        outcome: "configured",
        name: basename(path),
      })
    }

    const config = await validatedConfig()
    if (config.state === "missing") {
      return Response.json(
        { outcome: "unconfigured", error: "请先选择工作空间文件夹" },
        { status: 409 }
      )
    }
    if (config.state === "lost-permission") {
      return Response.json(
        { outcome: "lost-permission", error: "已保存的工作空间不可用，请重新选择" },
        { status: 409 }
      )
    }

    if (input.action === "write-text") {
      const directory = input.directories.reduce(
        (current, part) => join(current, part),
        config.path
      )
      await mkdir(directory, { recursive: true })
      await writeFile(
        join(directory, safeFilePart(input.fileName, "untitled.md")),
        input.content,
        "utf8"
      )
      return Response.json({ saved: true })
    }

    const asset = await readWorkspaceAsset(input.src)
    const directory = join(config.path, input.kind === "image" ? "images" : "videos")
    const extension = extensionForAsset(input.kind, asset.mimeType)
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, `${safeFilePart(input.id, input.kind)}.${extension}`),
      asset.bytes
    )
    return Response.json({ saved: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : "工作空间操作失败"
    const cancelled =
      (error instanceof Error && error.name === "AbortError") ||
      /User canceled|(-128)/i.test(message)
    return Response.json(
      {
        capability: serverCapability(),
        outcome: cancelled ? "cancelled" : "error",
        error: cancelled ? "已取消选择工作空间" : "工作空间操作失败，请检查权限后重试",
      },
      { status: cancelled ? 409 : 500 }
    )
  }
}
