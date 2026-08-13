import { createHash, randomUUID } from "node:crypto"
import { constants as fsConstants } from "node:fs"
import { lstat, open, readFile, rename, rm, stat } from "node:fs/promises"
import { basename, join } from "node:path"

import {
  CanvasAssetError,
  type CanvasAssetKind,
  type CanvasAssetStorageOptions,
  type StoredCanvasAsset,
} from "./asset-storage-contract"
import { validateCanvasAssetMedia } from "./asset-storage-validation"
import {
  assertSafeUserDataPath,
  ensureUserDataArea,
  fsyncDirectory,
} from "./user-data-root"

export async function existingRegularCanvasAsset(path: string) {
  try {
    const entry = await lstat(path)
    return entry.isFile() && !entry.isSymbolicLink()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
    throw error
  }
}

async function assertExistingFileMatches(
  path: string,
  expectedBytes: Buffer,
  expectedSha256: string
) {
  const fileStat = await stat(path)
  if (fileStat.size !== expectedBytes.length) {
    throw new CanvasAssetError(
      "media-signature-mismatch",
      "同名画布素材的已有内容不完整",
      500
    )
  }
  const existingSha256 = createHash("sha256")
    .update(await readFile(path))
    .digest("hex")
  if (existingSha256 !== expectedSha256) {
    throw new CanvasAssetError(
      "media-signature-mismatch",
      "同名画布素材的已有内容不一致",
      500
    )
  }
}

type AtomicWriteInput = {
  readonly bytes: Buffer
  readonly expectedSha256: string
  readonly path: string
}

async function atomicWriteNew(
  input: AtomicWriteInput,
  options: CanvasAssetStorageOptions
) {
  const directory = await ensureUserDataArea("asset", options)
  await assertSafeUserDataPath(directory, options)
  if (await existingRegularCanvasAsset(input.path)) {
    await assertExistingFileMatches(input.path, input.bytes, input.expectedSha256)
    return
  }

  const temporaryPath = join(
    directory,
    `.${basename(input.path)}.${randomUUID()}.tmp`
  )
  await assertSafeUserDataPath(temporaryPath, options)
  const handle = await open(
    temporaryPath,
    fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
    0o600
  )
  try {
    await handle.writeFile(input.bytes)
    await handle.sync()
  } finally {
    await handle.close()
  }

  try {
    if (await existingRegularCanvasAsset(input.path)) {
      await assertExistingFileMatches(input.path, input.bytes, input.expectedSha256)
      return
    }
    try {
      await rename(temporaryPath, input.path)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (
        !["EEXIST", "EPERM"].includes(code ?? "") ||
        !(await existingRegularCanvasAsset(input.path))
      ) throw error
      await assertExistingFileMatches(input.path, input.bytes, input.expectedSha256)
    }
    await fsyncDirectory(directory)
  } finally {
    await rm(temporaryPath, { force: true })
  }
}

export async function persistCanvasAsset(
  input: {
    readonly bytes: Buffer | Uint8Array
    readonly kind: CanvasAssetKind
    readonly mimeType: string
  },
  options: CanvasAssetStorageOptions = {}
): Promise<StoredCanvasAsset> {
  const bytes = Buffer.from(input.bytes)
  const validated = validateCanvasAssetMedia(
    bytes,
    input.mimeType,
    input.kind,
    options.maxBytes
  )
  const sha256 = createHash("sha256").update(bytes).digest("hex")
  const fileName = `${sha256}.${validated.definition.extension}`
  try {
    const directory = await ensureUserDataArea("asset", options)
    await atomicWriteNew(
      { bytes, expectedSha256: sha256, path: join(directory, fileName) },
      options
    )
  } catch (error) {
    if (error instanceof CanvasAssetError) throw error
    throw new CanvasAssetError("asset-write-failed", "画布素材保存失败", 500)
  }
  return {
    fileName,
    kind: input.kind,
    mimeType: validated.mimeType,
    sha256,
    size: bytes.length,
    url: `/canvas-assets/${fileName}`,
  }
}
