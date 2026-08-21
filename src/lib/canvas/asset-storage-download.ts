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
const MAX_DOWNLOAD_REDIRECTS = 4
const TRUSTED_MEDIA_HOSTS = [
  /^cdn\.hailuoai\.com$/,
  /^filecdn\.minimax\.chat$/,
  /^storage\.googleapis\.com$/,
  /^[a-z0-9.-]+\.googleusercontent\.com$/,
  /^[a-z0-9.-]+\.oss(?:-accelerate|-cn-[a-z0-9-]+|-ap-southeast-1)?\.aliyuncs\.com$/,
  /^[a-z0-9.-]+\.volccdn\.com$/,
  /^[a-z0-9.-]+\.byteimg\.com$/,
] as const

function isPrivateIpv4(address: string) {
  const parts = address.split(".").map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true
  const [a, b] = parts
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19))
}

function isPrivateAddress(address: string) {
  const normalized = address.toLowerCase().split("%", 1)[0]
  const family = isIP(normalized)
  if (family === 4) return isPrivateIpv4(normalized)
  if (family !== 6) return true
  if (normalized === "::" || normalized === "::1" || normalized.startsWith("fc") || normalized.startsWith("fd") || /^fe[89ab]/.test(normalized)) return true
  const mapped = normalized.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1]
  return mapped ? isPrivateIpv4(mapped) : false
}

async function assertSafeDownloadUrl(value: string, skipDnsLookup: boolean) {
  let url: URL
  try { url = new URL(value) } catch { throw new CanvasAssetError("download-failed", "媒体下载地址无效", 400) }
  const host = url.hostname.toLowerCase()
  if (url.protocol !== "https:" || url.username || url.password || !host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    throw new CanvasAssetError("download-failed", "媒体下载地址不安全", 400)
  }
  if (isIP(host) && isPrivateAddress(host)) {
    throw new CanvasAssetError("download-failed", "媒体下载地址不安全", 400)
  }
  if (!skipDnsLookup && !TRUSTED_MEDIA_HOSTS.some((pattern) => pattern.test(host))) {
    throw new CanvasAssetError("download-failed", "媒体下载域名不在安全允许列表", 400)
  }
  if (!skipDnsLookup && !isIP(host)) {
    let records: Array<{ address: string; family: number }>
    try { records = await lookup(host, { all: true, verbatim: true }) } catch { throw new CanvasAssetError("download-failed", "媒体下载地址无法解析", 502) }
    if (records.length === 0 || records.some((record) => isPrivateAddress(record.address))) {
      throw new CanvasAssetError("download-failed", "媒体下载地址不安全", 400)
    }
  }
  return url
}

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
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS
  )
  try {
    let response: Response | undefined
    let currentUrl = url
    try {
      for (let redirect = 0; redirect <= MAX_DOWNLOAD_REDIRECTS; redirect += 1) {
        const safeUrl = await assertSafeDownloadUrl(currentUrl, Boolean(options.fetchImpl))
        response = await (options.fetchImpl ?? fetch)(safeUrl.toString(), {
          signal: controller.signal,
          redirect: "manual",
        })
        if (response.status < 300 || response.status >= 400) break
        const location = response.headers.get("location")
        if (!location || redirect === MAX_DOWNLOAD_REDIRECTS) {
          throw new CanvasAssetError("download-failed", "媒体下载重定向无效", 502)
        }
        currentUrl = new URL(location, safeUrl).toString()
      }
    } catch (error) {
      if (error instanceof CanvasAssetError) throw error
      if (
        controller.signal.aborted ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        throw new CanvasAssetError("download-timeout", "媒体下载超时", 504)
      }
      throw new CanvasAssetError("download-failed", "媒体下载失败", 502)
    }
    if (!response) throw new CanvasAssetError("download-failed", "媒体下载失败", 502)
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
import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
