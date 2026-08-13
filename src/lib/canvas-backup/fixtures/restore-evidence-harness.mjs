import { createHash } from "node:crypto"
import { access, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createServer } from "vite"

const evidenceRoot = process.argv[2]
if (!evidenceRoot) throw new Error("evidence output directory is required")
await mkdir(evidenceRoot, { recursive: true })
const root = await mkdtemp(join(tmpdir(), "lhy-restore-evidence-"))
const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true },
})

let result
try {
  const archive = await server.ssrLoadModule("/src/lib/canvas-backup/archive.ts")
  const backup = await server.ssrLoadModule("/src/lib/canvas-backup/create.ts")
  const currentState = await server.ssrLoadModule(
    "/src/lib/canvas-backup/current-state.ts"
  )
  const restore = await server.ssrLoadModule("/src/lib/canvas-backup/restore.ts")
  const fixture = await server.ssrLoadModule(
    "/src/lib/canvas-backup/store-test-fixtures.ts"
  )
  const now = () => new Date("2026-08-12T09:00:00.000Z")
  const options = {
    dataRoot: join(root, "data-root"),
    repositoryRoot: process.cwd(),
    appVersion: "2.1.3",
    now,
    resolveLocalAsset: fixture.storeAssetResolver,
  }
  const current = await currentState.publishCurrentCanvas({
    baseRevision: null,
    acknowledgement: "browser-new",
    canvas: fixture.makeStoreCanvas("evidence-old"),
    versions: fixture.makeStoreVersions(),
  }, options)
  const target = await archive.buildCanvasBackup({
    canvas: fixture.makeStoreCanvas("evidence-new"),
    versions: fixture.makeStoreVersions(),
    appVersion: "2.1.3",
    createdAt: now().toISOString(),
    reason: "manual",
    resolveLocalAsset: fixture.storeAssetResolver,
  })
  await writeFile(join(evidenceRoot, "restore-fixture.zip"), target.bytes)
  const preview = await restore.previewCanvasRestore({
    source: { kind: "upload", bytes: target.bytes },
    browserBaseRevision: current.revision,
  }, options)
  const created = await backup.createStoredCanvasBackup({
    reason: "pre-restore",
    expectedRevision: current.revision,
  }, options)
  if (created.outcome !== "created") throw new Error("pre-restore backup was not created")
  const committed = await restore.commitCanvasRestore({
    token: preview.token,
    serverBaseRevision: current.revision,
    browserBaseRevision: current.revision,
    preRestoreBackupId: created.backup.id,
  }, options)
  await restore.markCanvasRestoreBrowserImported({
    journalId: committed.journal.id,
    revision: preview.targetRevision,
  }, options)
  const verified = await restore.verifyCanvasRestore({
    journalId: committed.journal.id,
    revision: preview.targetRevision,
  }, options)
  const assets = await readdir(join(options.dataRoot, "data", "canvas-assets"))
  result = {
    archiveFile: "restore-fixture.zip",
    archiveBytes: target.bytes.length,
    archiveSha256: createHash("sha256").update(target.bytes).digest("hex"),
    revision: preview.targetRevision,
    counts: { images: preview.imageCount, videos: preview.videoCount },
    phase: verified.phase,
    pending: await restore.readPendingCanvasRestore(options),
    assetFiles: assets.sort(),
    portableJournal: !JSON.stringify(verified).includes(root),
  }
} finally {
  await server.close()
  await rm(root, { recursive: true, force: true })
}

let cleanupRootRemoved = false
try {
  await access(root)
} catch (error) {
  cleanupRootRemoved = error instanceof Error && "code" in error && error.code === "ENOENT"
}
process.stdout.write(JSON.stringify({ ...result, cleanupRootRemoved }, null, 2) + "\n")
