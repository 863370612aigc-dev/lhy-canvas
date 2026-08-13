import { createServer } from "vite"

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true },
})

let result
try {
  const restore = await server.ssrLoadModule("/src/lib/canvas-backup/restore.ts")
  const currentState = await server.ssrLoadModule(
    "/src/lib/canvas-backup/current-state.ts"
  )
  const options = {
    dataRoot: process.argv[2],
    repositoryRoot: process.cwd(),
  }
  const pending = await restore.readPendingCanvasRestore(options)
  const current = await currentState.readCurrentCanvasState(options)
  result = {
    phase: pending?.phase ?? null,
    mode: pending?.mode ?? null,
    targetRevision: pending?.targetRevision ?? null,
    currentRevision: current?.revision ?? null,
  }
} finally {
  await server.close()
}

process.stdout.write(`LHY_RESTORE_RESTART_RESULT:${JSON.stringify(result)}\n`)
