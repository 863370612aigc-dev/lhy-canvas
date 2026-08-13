import { readFile, stat } from "node:fs/promises"
import { extname, join, resolve } from "node:path"

import {
  CanvasAssetError,
  type CanvasAssetStorageOptions,
  type ReadCanvasAsset,
} from "./asset-storage-contract"
import { MIME_BY_CANVAS_ASSET_EXTENSION, validateCanvasAssetFileName } from "./asset-storage-validation"
import { existingRegularCanvasAsset } from "./asset-storage-writer"
import { inspectUserDataArea } from "./user-data-root"

function legacyCanvasAssetRoot(options: CanvasAssetStorageOptions) {
  return resolve(
    options.legacyRoot ??
      join(options.repositoryRoot ?? process.cwd(), "public", "canvas-assets")
  )
}

async function readAssetAt(
  directory: string,
  fileName: string,
  source: ReadCanvasAsset["source"]
): Promise<ReadCanvasAsset | undefined> {
  const extension = extname(fileName).toLowerCase()
  if (source === "private" && [".glb", ".gltf"].includes(extension)) {
    return undefined
  }
  const mimeType = MIME_BY_CANVAS_ASSET_EXTENSION[extension]
  if (!mimeType) return undefined
  const filePath = join(directory, fileName)
  if (!(await existingRegularCanvasAsset(filePath))) return undefined
  const fileStat = await stat(filePath)
  return {
    bytes: await readFile(filePath),
    fileName,
    mimeType,
    size: fileStat.size,
    source,
  }
}

export async function readCanvasAsset(
  fileName: string,
  options: CanvasAssetStorageOptions = {}
) {
  validateCanvasAssetFileName(fileName)
  try {
    const privateDirectory = await inspectUserDataArea("asset", options)
    const asset =
      (await readAssetAt(privateDirectory, fileName, "private")) ??
      (await readAssetAt(legacyCanvasAssetRoot(options), fileName, "legacy"))
    if (!asset) {
      throw new CanvasAssetError("asset-not-found", "画布素材不存在", 404)
    }
    return asset
  } catch (error) {
    if (error instanceof CanvasAssetError) throw error
    throw new CanvasAssetError("asset-read-failed", "无法安全读取画布素材", 500)
  }
}

export function canvasAssetNameFromUrl(src: string) {
  if (!src.startsWith("/canvas-assets/")) return undefined
  const fileName = src.slice("/canvas-assets/".length)
  try {
    validateCanvasAssetFileName(fileName)
  } catch {
    return undefined
  }
  return src === `/canvas-assets/${fileName}` ? fileName : undefined
}

export async function readCanvasAssetUrl(
  src: string,
  options: CanvasAssetStorageOptions = {}
) {
  const fileName = canvasAssetNameFromUrl(src)
  if (!fileName) {
    throw new CanvasAssetError("invalid-asset-name", "画布素材地址无效", 400)
  }
  return readCanvasAsset(fileName, options)
}
