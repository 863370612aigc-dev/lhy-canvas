import { readFile, stat } from "node:fs/promises"
import { basename, extname, join } from "node:path"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type RouteContext = {
  params: Promise<{ fileName: string }>
}

const CONTENT_TYPES: Record<string, string> = {
  ".gif": "image/gif",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".svg": "image/svg+xml; charset=utf-8",
  ".webm": "video/webm",
  ".webp": "image/webp",
}

function resolveAssetPath(fileName: string) {
  if (
    !fileName ||
    basename(fileName) !== fileName ||
    !/^[a-zA-Z0-9._-]+$/.test(fileName)
  ) {
    return undefined
  }
  return join(process.cwd(), "public", "canvas-assets", fileName)
}

async function assetResponse(
  request: Request,
  context: RouteContext,
  includeBody: boolean
) {
  const { fileName } = await context.params
  const filePath = resolveAssetPath(fileName)
  if (!filePath) return new Response("Not found", { status: 404 })

  try {
    const fileStat = await stat(filePath)
    if (!fileStat.isFile()) return new Response("Not found", { status: 404 })

    const contentType = CONTENT_TYPES[extname(fileName).toLowerCase()] || "application/octet-stream"
    const headers = new Headers({
      "Cache-Control": "private, no-cache",
      "Content-Length": String(fileStat.size),
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
    })

    if (!includeBody) return new Response(null, { status: 200, headers })
    return new Response(new Uint8Array(await readFile(filePath)), { status: 200, headers })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === "ENOENT" || code === "EISDIR") {
      return new Response("Not found", { status: 404 })
    }
    return new Response("Asset read failed", { status: 500 })
  }
}

export async function GET(request: Request, context: RouteContext) {
  return assetResponse(request, context, true)
}

export async function HEAD(request: Request, context: RouteContext) {
  return assetResponse(request, context, false)
}
