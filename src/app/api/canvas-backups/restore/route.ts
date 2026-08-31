import { z } from "zod"

import {
  commitCanvasRestore,
  continueCanvasRestore,
  markCanvasRestoreBrowserImported,
  readPendingCanvasRestore,
  rollbackCanvasRestore,
  verifyCanvasRestore,
} from "@/lib/canvas-backup/restore"

import {
  MAX_SMALL_JSON_REQUEST_BYTES,
  canvasBackupRoute,
  jsonResponse,
  readJsonRequest,
} from "../_shared"
import { validateSameOriginWrite } from "@/lib/server/request-security"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const hashSchema = z.string().regex(/^[a-f0-9]{64}$/)
const safeIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,127}$/)
const restoreRequestSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("commit"),
      token: z.string().regex(/^[A-Za-z0-9_-]{40,256}$/),
      serverBaseRevision: hashSchema,
      browserBaseRevision: hashSchema,
      preRestoreBackupId: safeIdSchema,
    })
    .strict(),
  z.object({ action: z.literal("continue"), journalId: safeIdSchema }).strict(),
  z.object({ action: z.literal("rollback"), journalId: safeIdSchema }).strict(),
  z
    .object({
      action: z.literal("browser-imported"),
      journalId: safeIdSchema,
      revision: hashSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal("verify"),
      journalId: safeIdSchema,
      revision: hashSchema,
    })
    .strict(),
])

export async function GET(request: Request) {
  return canvasBackupRoute(request, async (options) => {
    const pending = await readPendingCanvasRestore(options)
    return jsonResponse({ pending })
  })
}

export async function POST(request: Request) {
  const rejected = validateSameOriginWrite(request)
  if (rejected) return rejected

  return canvasBackupRoute(request, async (options) => {
    const input = restoreRequestSchema.parse(
      await readJsonRequest(request, MAX_SMALL_JSON_REQUEST_BYTES)
    )
    switch (input.action) {
      case "commit":
        return jsonResponse({ restore: await commitCanvasRestore(input, options) })
      case "continue":
        return jsonResponse({ restore: await continueCanvasRestore(input, options) })
      case "rollback":
        return jsonResponse({ restore: await rollbackCanvasRestore(input, options) })
      case "browser-imported":
        return jsonResponse({ journal: await markCanvasRestoreBrowserImported(input, options) })
      case "verify":
        return jsonResponse({ journal: await verifyCanvasRestore(input, options) })
    }
  })
}
