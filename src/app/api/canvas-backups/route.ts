import { z } from "zod"

import {
  createStoredCanvasBackup,
  listStoredCanvasBackups,
} from "@/lib/canvas-backup/create"
import {
  readPendingCanvasRestore,
  RestoreServiceError,
} from "@/lib/canvas-backup/restore"

import {
  MAX_SMALL_JSON_REQUEST_BYTES,
  canvasBackupRoute,
  jsonResponse,
  parseStrictQuery,
  readJsonRequest,
} from "./_shared"
import { validateSameOriginWrite } from "@/lib/server/request-security"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const hashSchema = z.string().regex(/^[a-f0-9]{64}$/)
const createSchema = z
  .object({
    reason: z.enum(["manual", "automatic", "pre-restore"]),
    expectedRevision: hashSchema.optional(),
  })
  .strict()
const listQuerySchema = z
  .object({ verify: z.enum(["true", "false"]).optional() })
  .strict()

export async function GET(request: Request) {
  return canvasBackupRoute(request, async (options) => {
    const query = parseStrictQuery(request, listQuerySchema)
    const backups = await listStoredCanvasBackups({ verify: query.verify !== "false" }, options)
    return jsonResponse({ backups })
  })
}

export async function POST(request: Request) {
  const rejected = validateSameOriginWrite(request)
  if (rejected) return rejected

  return canvasBackupRoute(request, async (options) => {
    const input = createSchema.parse(
      await readJsonRequest(request, MAX_SMALL_JSON_REQUEST_BYTES)
    )
    if (await readPendingCanvasRestore(options)) {
      throw new RestoreServiceError(
        "restore-locked",
        "Backup creation is blocked while restore is pending",
        423
      )
    }
    const result = await createStoredCanvasBackup(input, options)
    return jsonResponse({ result }, result.outcome === "created" ? 201 : 200)
  })
}
