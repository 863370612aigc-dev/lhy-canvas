import type { UserDataRootOptions } from "./user-data-root"

export type CanvasAssetKind = "image" | "video"

export type CanvasAssetStorageOptions = UserDataRootOptions & {
  readonly fetchImpl?: typeof fetch
  readonly legacyRoot?: string
  readonly maxBytes?: number
  readonly timeoutMs?: number
}

export type StoredCanvasAsset = {
  readonly fileName: string
  readonly kind: CanvasAssetKind
  readonly mimeType: string
  readonly sha256: string
  readonly size: number
  readonly url: string
}

export type ReadCanvasAsset = {
  readonly bytes: Buffer
  readonly fileName: string
  readonly mimeType: string
  readonly size: number
  readonly source: "private" | "legacy"
}

export type CanvasAssetErrorCode =
  | "asset-not-found"
  | "asset-read-failed"
  | "asset-write-failed"
  | "download-failed"
  | "download-timeout"
  | "empty-media"
  | "invalid-asset-name"
  | "media-signature-mismatch"
  | "media-too-large"
  | "svg-write-forbidden"
  | "unexpected-media-type"
  | "unsupported-media-type"

export class CanvasAssetError extends Error {
  constructor(
    readonly code: CanvasAssetErrorCode,
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = "CanvasAssetError"
  }
}
