import { createHash } from "node:crypto"

import { createServer } from "vite"

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true },
})

let result
try {
  const currentState = await server.ssrLoadModule(
    "/src/lib/canvas-backup/current-state.ts"
  )
  const backup = await server.ssrLoadModule("/src/lib/canvas-backup/create.ts")
  const options = {
    dataRoot: process.argv[2],
    repositoryRoot: process.cwd(),
  }
  const state = await currentState.readCurrentCanvasState(options)
  const history = await backup.listStoredCanvasBackups({ verify: true }, options)
  const selected = history.find((entry) => entry.integrity === "verified")
  const stored = selected
    ? await backup.getStoredCanvasBackup(selected.id, options)
    : null
  result = {
    revision: state?.revision ?? null,
    versions: state?.versions.map((version) => version.versionId) ?? [],
    history: history.map((entry) => ({
      id: entry.id,
      reason: entry.reason,
      revision: entry.revision,
      integrity: entry.integrity,
    })),
    downloadedSha256: stored
      ? createHash("sha256").update(stored.bytes).digest("hex")
      : null,
  }
} finally {
  await server.close()
}

process.stdout.write(`LHY_CANVAS_RESTART_RESULT:${JSON.stringify(result)}\n`)
