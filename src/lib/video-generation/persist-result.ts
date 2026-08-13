import {
  CanvasAssetError,
  downloadAndPersistCanvasAsset,
} from "../canvas/asset-storage"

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
  if (!/^https?:\/\//i.test(result.src)) {
    throw new Error("视频生成完成，但返回了无法保存的视频地址")
  }

  try {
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
