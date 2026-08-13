import { randomUUID } from "node:crypto"
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { persistCanvasAsset } from "./asset-storage"

type AssetResolutionFixture = {
  readonly dataRoot: string
  readonly legacyOnlyBytes: Buffer
  readonly legacyOnlyUrl: string
  readonly privateBytes: Buffer
  readonly privateUrl: string
}

const cleanupPaths: string[] = []

export async function createAssetResolutionFixture(input: {
  readonly legacyCollisionBytes: Buffer
  readonly legacyOnlyBytes: Buffer
  readonly privateBytes: Buffer
  readonly testName: string
}): Promise<AssetResolutionFixture> {
  const dataRoot = await mkdtemp(join(tmpdir(), `lhy-${input.testName}-`))
  const legacyRoot = join(process.cwd(), "public", "canvas-assets")
  const stored = await persistCanvasAsset(
    { bytes: input.privateBytes, kind: "image", mimeType: "image/png" },
    { dataRoot, repositoryRoot: process.cwd() }
  )
  const legacyOnlyName = `lhy-${input.testName}-${randomUUID()}.png`
  const collisionPath = join(legacyRoot, stored.fileName)
  const legacyOnlyPath = join(legacyRoot, legacyOnlyName)
  await mkdir(legacyRoot, { recursive: true })
  await writeFile(collisionPath, input.legacyCollisionBytes)
  await writeFile(legacyOnlyPath, input.legacyOnlyBytes)
  cleanupPaths.push(collisionPath, legacyOnlyPath, dataRoot)
  process.env.LHY_CANVAS_DATA_DIR = dataRoot
  return {
    dataRoot,
    legacyOnlyBytes: input.legacyOnlyBytes,
    legacyOnlyUrl: `/canvas-assets/${legacyOnlyName}`,
    privateBytes: input.privateBytes,
    privateUrl: stored.url,
  }
}

export async function cleanupAssetResolutionFixtures() {
  for (const path of cleanupPaths.splice(0).reverse()) {
    await rm(path, { recursive: true, force: true })
  }
}

export async function createBrokenAssetDataRoot(testName: string) {
  const parent = await mkdtemp(join(tmpdir(), `lhy-${testName}-`))
  const target = join(parent, "removed-target")
  const dataRoot = join(parent, "broken-data-root")
  await mkdir(target)
  await symlink(target, dataRoot, process.platform === "win32" ? "junction" : "dir")
  await rm(target, { recursive: true })
  cleanupPaths.push(parent)
  process.env.LHY_CANVAS_DATA_DIR = dataRoot
  return dataRoot
}
