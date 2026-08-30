import type { ImageVersion } from "@/lib/canvas/types"
import {
  CanvasAssetError,
  downloadAndPersistCanvasAsset,
  persistCanvasAsset,
} from "../../../lib/canvas/asset-storage"
import { validateJsonSameOriginWrite } from "@/lib/server/request-security"

export const runtime = "nodejs"

type PersistAssetRequest = {
  version?: ImageVersion
}

const MAX_IMAGE_REQUEST_BYTES = 48 * 1024 * 1024

function isImageVersion(value: unknown): value is ImageVersion {
  if (!value || typeof value !== "object") return false
  const version = value as Partial<ImageVersion>
  return (
    typeof version.versionId === "string" &&
    version.versionId.length > 0 &&
    version.versionId.length <= 200 &&
    typeof version.prompt === "string" &&
    version.prompt.length <= 100_000 &&
    typeof version.src === "string" &&
    version.src.length > 0 &&
    version.src.length <= MAX_IMAGE_REQUEST_BYTES &&
    Number.isFinite(version.width) &&
    Number(version.width) > 0 &&
    Number.isFinite(version.height) &&
    Number(version.height) > 0 &&
    typeof version.createdAt === "string"
  )
}

async function readRequestJson(request: Request) {
  const declaredLength = request.headers.get("content-length")
  if (declaredLength && Number(declaredLength) > MAX_IMAGE_REQUEST_BYTES) {
    throw new CanvasAssetError("media-too-large", "图片请求超过大小限制", 413)
  }
  const reader = request.body?.getReader()
  if (!reader) return {}
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_IMAGE_REQUEST_BYTES) {
      await reader.cancel()
      throw new CanvasAssetError("media-too-large", "图片请求超过大小限制", 413)
    }
    chunks.push(value)
  }
  return JSON.parse(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total).toString("utf8"))
}

function parseDataUrl(src: string) {
  const match = /^data:([^,]*),([\s\S]*)$/.exec(src)
  if (!match) return undefined
  const metadata = match[1] || "application/octet-stream"
  const parts = metadata.split(";").filter(Boolean)
  const mimeType =
    parts[0] && !parts[0].includes("=")
      ? parts[0]
      : "application/octet-stream"
  const isBase64 = parts.some((part) => part.toLowerCase() === "base64")
  let bytes: Buffer
  try {
    bytes = isBase64
      ? Buffer.from(match[2], "base64")
      : Buffer.from(decodeURIComponent(match[2]))
  } catch {
    throw new CanvasAssetError("unsupported-media-type", "图片数据格式无效", 400)
  }
  return { bytes, mimeType }
}

async function persistImageSource(src: string) {
  const inline = parseDataUrl(src)
  if (inline) {
    return persistCanvasAsset({ ...inline, kind: "image" })
  }
  if (!/^https?:\/\//i.test(src)) {
    throw new CanvasAssetError(
      "download-failed",
      "仅支持 data URL 或远程图片 URL",
      400
    )
  }
  return downloadAndPersistCanvasAsset(src, "image")
}

export async function POST(request: Request) {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected

  let body: PersistAssetRequest
  try {
    body = (await readRequestJson(request)) as PersistAssetRequest
  } catch (error) {
    if (error instanceof CanvasAssetError) {
      return Response.json({ error: error.message }, { status: error.status })
    }
    return Response.json({ error: "请求内容不是有效 JSON" }, { status: 400 })
  }
  const version = body.version
  if (!isImageVersion(version)) {
    return Response.json({ error: "缺少图片版本数据" }, { status: 400 })
  }

  try {
    const asset = await persistImageSource(version.src)
    return Response.json({
      version: {
        ...version,
        src: asset.url,
      } satisfies ImageVersion,
      asset: {
        fileName: asset.fileName,
        mimeType: asset.mimeType,
        sha256: asset.sha256,
        size: asset.size,
      },
    })
  } catch (error) {
    if (error instanceof CanvasAssetError) {
      return Response.json({ error: error.message }, { status: error.status })
    }
    return Response.json({ error: "图片资产保存失败" }, { status: 500 })
  }
}
