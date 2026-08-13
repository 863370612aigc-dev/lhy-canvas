import { basename } from "node:path"

import {
  CanvasAssetError,
  type CanvasAssetKind,
} from "./asset-storage-contract"
import { detectMediaSignature } from "./media-signature"

type MediaDefinition = {
  readonly extension: string
  readonly kind: CanvasAssetKind
}

const DEFAULT_IMAGE_MAX_BYTES = 32 * 1024 * 1024
const DEFAULT_VIDEO_MAX_BYTES = 512 * 1024 * 1024

const MEDIA_BY_MIME: Readonly<Record<string, MediaDefinition>> = {
  "image/avif": { extension: "avif", kind: "image" },
  "image/gif": { extension: "gif", kind: "image" },
  "image/jpeg": { extension: "jpg", kind: "image" },
  "image/png": { extension: "png", kind: "image" },
  "image/svg+xml": { extension: "svg", kind: "image" },
  "image/webp": { extension: "webp", kind: "image" },
  "video/mp4": { extension: "mp4", kind: "video" },
  "video/quicktime": { extension: "mov", kind: "video" },
  "video/webm": { extension: "webm", kind: "video" },
}

export const MIME_BY_CANVAS_ASSET_EXTENSION: Readonly<Record<string, string>> = {
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".mov": "video/quicktime",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webm": "video/webm",
  ".webp": "image/webp",
}

const WINDOWS_DEVICE_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

export function normalizeCanvasAssetMimeType(mimeType: string) {
  const normalized = mimeType.split(";", 1)[0].trim().toLowerCase()
  return normalized === "image/jpg" ? "image/jpeg" : normalized
}

export function maxCanvasAssetBytes(kind: CanvasAssetKind, override?: number) {
  return override ?? (kind === "image" ? DEFAULT_IMAGE_MAX_BYTES : DEFAULT_VIDEO_MAX_BYTES)
}

export function validateCanvasAssetMedia(
  bytes: Buffer,
  mimeType: string,
  kind: CanvasAssetKind,
  maxBytes?: number
) {
  const normalizedMime = normalizeCanvasAssetMimeType(mimeType)
  const definition = MEDIA_BY_MIME[normalizedMime]
  if (!definition || definition.kind !== kind) {
    throw new CanvasAssetError(
      "unsupported-media-type",
      `${kind === "image" ? "图片" : "视频"}格式不受支持`,
      415
    )
  }
  if (normalizedMime === "image/svg+xml") {
    throw new CanvasAssetError(
      "svg-write-forbidden",
      "出于安全原因，不能把 SVG 写入画布素材存储",
      415
    )
  }
  if (bytes.length === 0) {
    throw new CanvasAssetError("empty-media", "媒体文件不能为空", 400)
  }
  if (bytes.length > maxCanvasAssetBytes(kind, maxBytes)) {
    throw new CanvasAssetError("media-too-large", "媒体文件超过大小限制", 413)
  }
  if (detectMediaSignature(bytes)?.mimeType !== normalizedMime) {
    throw new CanvasAssetError(
      "media-signature-mismatch",
      "媒体内容与声明格式不一致",
      415
    )
  }
  return { definition, mimeType: normalizedMime }
}

export function validateCanvasAssetFileName(fileName: string) {
  if (
    !fileName ||
    basename(fileName) !== fileName ||
    fileName === "." ||
    fileName === ".." ||
    fileName.endsWith(".") ||
    fileName.endsWith(" ") ||
    WINDOWS_DEVICE_NAME.test(fileName) ||
    !/^[a-zA-Z0-9._-]+$/.test(fileName)
  ) {
    throw new CanvasAssetError("invalid-asset-name", "画布素材名称无效", 400)
  }
  return fileName
}
