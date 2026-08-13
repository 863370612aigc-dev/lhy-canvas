import { extname } from "node:path"

import {
  CanvasAssetError,
  readCanvasAsset,
  validateCanvasAssetFileName,
} from "../../../lib/canvas/asset-storage"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type RouteContext = {
  params: Promise<{ fileName: string }>
}

const CONTENT_TYPES: Record<string, string> = {
  ".avif": "image/avif",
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
  try {
    validateCanvasAssetFileName(fileName)
  } catch {
    return undefined
  }
  return fileName
}

async function assetResponse(
  request: Request,
  context: RouteContext,
  includeBody: boolean
) {
  const { fileName } = await context.params
  const assetName = resolveAssetPath(fileName)
  if (!assetName) return new Response("Not found", { status: 404 })

  try {
    const asset = await readCanvasAsset(assetName)
    const contentType =
      CONTENT_TYPES[extname(fileName).toLowerCase()] || asset.mimeType
    const headers = new Headers({
      "Cache-Control": "private, no-cache",
      "Content-Length": String(asset.size),
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
    })
    if (extname(fileName).toLowerCase() === ".svg") {
      headers.set("Content-Disposition", `attachment; filename="${fileName}"`)
      headers.set(
        "Content-Security-Policy",
        "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox"
      )
    }

    if (!includeBody) return new Response(null, { status: 200, headers })
    return new Response(new Uint8Array(asset.bytes), { status: 200, headers })
  } catch (error) {
    if (error instanceof CanvasAssetError && error.status === 404) {
      return new Response("Not found", { status: 404 })
    }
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
