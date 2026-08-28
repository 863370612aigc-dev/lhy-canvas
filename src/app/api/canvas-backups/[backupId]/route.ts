import { z } from "zod"

import { getStoredCanvasBackup } from "@/lib/canvas-backup/create"

import {
  canvasBackupRoute,
  jsonResponse,
  parseStrictQuery,
  safeContentDisposition,
  withNoStore,
} from "../_shared"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type RouteContext = {
  params: Promise<{ backupId: string }>
}

const paramsSchema = z
  .object({ backupId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,127}$/) })
  .strict()
const itemQuerySchema = z
  .object({ download: z.enum(["0", "1"]).optional() })
  .strict()

export async function GET(request: Request, context: RouteContext) {
  return canvasBackupRoute(request, async (options) => {
    const { backupId } = paramsSchema.parse(await context.params)
    const query = parseStrictQuery(request, itemQuerySchema)
    const stored = await getStoredCanvasBackup(backupId, options)
    if (query.download !== "1") return jsonResponse({ backup: stored.summary })

    return withNoStore(
      new Response(Buffer.from(stored.bytes), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Length": String(stored.bytes.byteLength),
          "Content-Disposition": safeContentDisposition(stored.summary.fileName),
          "X-Content-Type-Options": "nosniff",
        },
      })
    )
  })
}
