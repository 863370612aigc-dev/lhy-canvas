import {
  CanvasAssetError,
  type CanvasAssetKind,
  type CanvasAssetStorageOptions,
} from "./asset-storage-contract"
import {
  maxCanvasAssetBytes,
  normalizeCanvasAssetMimeType,
} from "./asset-storage-validation"
import { persistCanvasAsset } from "./asset-storage-writer"

const DEFAULT_DOWNLOAD_TIMEOUT_MS = 30_000

async function readBoundedResponse(response: Response, maxBytes: number) {
  const declaredLength = response.headers.get("content-length")
  if (declaredLength && Number(declaredLength) > maxBytes) {
    throw new CanvasAssetError("media-too-large", "媒体文件超过大小限制", 413)
  }
  const reader = response.body?.getReader()
  if (!reader) return Buffer.alloc(0)
  const chunks: Buffer[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new CanvasAssetError("media-too-large", "媒体文件超过大小限制", 413)
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks, total)
}

export async function downloadAndPersistCanvasAsset(
  url: string,
  kind: CanvasAssetKind,
  options: CanvasAssetStorageOptions = {}
) {
  if (!/^https?:\/\//i.test(url)) {
    throw new CanvasAssetError("download-failed", "媒体下载地址无效", 400)
  }
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS
  )
  try {
    let response: Response
    try {
      response = await (options.fetchImpl ?? fetch)(url, {
        signal: controller.signal,
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        throw new CanvasAssetError("download-timeout", "媒体下载超时", 504)
      }
      throw new CanvasAssetError("download-failed", "媒体下载失败", 502)
    }
    if (!response.ok) {
      throw new CanvasAssetError(
        "download-failed",
        `媒体下载失败（HTTP ${response.status}）`,
        502
      )
    }
    const mimeType = normalizeCanvasAssetMimeType(
      response.headers.get("content-type") ?? ""
    )
    if (!mimeType.startsWith(`${kind}/`)) {
      throw new CanvasAssetError(
        "unexpected-media-type",
        `远程内容不是${kind === "image" ? "图片" : "视频"}`,
        415
      )
    }
    let bytes: Buffer
    try {
      bytes = await readBoundedResponse(
        response,
        maxCanvasAssetBytes(kind, options.maxBytes)
      )
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        throw new CanvasAssetError("download-timeout", "媒体下载超时", 504)
      }
      throw error
    }
    return persistCanvasAsset({ bytes, kind, mimeType }, options)
  } finally {
    clearTimeout(timer)
  }
}
