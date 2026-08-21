import {
  CanvasAssetError,
  downloadAndPersistCanvasAsset,
  persistCanvasAsset,
} from "../canvas/asset-storage"
import { maxCanvasAssetBytes } from "../canvas/asset-storage-validation"

import type { VideoGenerationResult } from "./types"

type PersistVideoResultOptions = {
  dataRoot?: string
  fetchImpl?: typeof fetch
  maxBytes?: number
  repositoryRoot?: string
  root?: string
  timeoutMs?: number
}

export async function persistVideoGenerationResult(
  result: VideoGenerationResult,
  options: PersistVideoResultOptions = {}
): Promise<VideoGenerationResult> {
  if (result.src.startsWith("/canvas-assets/")) return result
  const dataVideo = /^data:(video\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(result.src)
  if (!dataVideo && !/^https?:\/\//i.test(result.src)) {
    throw new Error("视频生成完成，但返回了无法保存的视频地址")
  }

  try {
    if (dataVideo) {
      const base64 = dataVideo[2].replace(/\s+/g, "")
      if (Math.floor(base64.length * 3 / 4) > maxCanvasAssetBytes("video", options.maxBytes)) {
        throw new CanvasAssetError("media-too-large", "媒体文件超过大小限制", 413)
      }
      const asset = await persistCanvasAsset({
        bytes: Buffer.from(base64, "base64"),
        kind: "video",
        mimeType: dataVideo[1],
      }, {
        dataRoot: options.dataRoot ?? options.root,
        maxBytes: options.maxBytes,
        repositoryRoot: options.repositoryRoot,
      })
      return { ...result, src: asset.url }
    }
    const asset = await downloadAndPersistCanvasAsset(result.src, "video", {
      dataRoot: options.dataRoot ?? options.root,
      fetchImpl: options.fetchImpl,
      maxBytes: options.maxBytes,
      repositoryRoot: options.repositoryRoot,
      timeoutMs: options.timeoutMs,
    })
    return { ...result, src: asset.url }
  } catch (error) {
    if (error instanceof CanvasAssetError) {
      if (error.code === "download-timeout") {
        throw new Error("视频已生成，但下载到画布超时")
      }
      if (error.code === "download-failed") {
        throw new Error(`视频已生成，但下载到画布失败：${error.message}`)
      }
      throw new Error(`视频已生成，但不能安全保存：${error.message}`)
    }
    throw new Error("视频已生成，但保存到画布失败")
  }
}
