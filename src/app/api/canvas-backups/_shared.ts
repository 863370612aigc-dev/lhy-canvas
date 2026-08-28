import { z } from "zod"

import { CanvasBackupStoreError, isMissing } from "@/lib/canvas-backup/store"
import { RestoreServiceError } from "@/lib/canvas-backup/restore"
import { cleanupExpiredRestoreStaging } from "@/lib/canvas-backup/restore"
import { BackupContractError } from "@/lib/canvas-backup/schema"
import { DEFAULT_BACKUP_LIMITS } from "@/lib/canvas-backup/zip-metadata"
import { CanvasAssetError } from "@/lib/canvas/asset-storage"
import { validateCanvasProjectId, type CanvasProjectScopeOptions } from "@/lib/canvas-backup/project-scope"
import { resolveUserDataRoot, UserDataRootError } from "@/lib/canvas/user-data-root"

export const MAX_SMALL_JSON_REQUEST_BYTES = 64 * 1024
export const MAX_STATE_REQUEST_BYTES = 96 * 1024 * 1024
export const MAX_PREVIEW_REQUEST_BYTES =
  DEFAULT_BACKUP_LIMITS.maxArchiveBytes + 1024 * 1024

const EXPOSED_STATUSES = new Set([400, 404, 409, 413, 422, 423, 500])
const GENERIC_MESSAGES: Readonly<Record<number, string>> = {
  400: "Invalid request",
  404: "Backup resource was not found",
  409: "The request conflicts with the current canvas state",
  413: "Request is too large",
  422: "Backup integrity or schema validation failed",
  423: "A canvas restore is pending",
  500: "Local canvas storage operation failed",
}

export class CanvasBackupRouteError extends Error {
  readonly name = "CanvasBackupRouteError"

  constructor(
    readonly code: string,
    message: string,
    readonly status: number
  ) {
    super(message)
    Object.setPrototypeOf(this, new.target.prototype)
  }
}

export async function canvasBackupRoute(
  request: Request | undefined,
  operation: (options: CanvasProjectScopeOptions) => Promise<Response>
): Promise<Response> {
  try {
    resolveUserDataRoot()
    let projectId: string | undefined
    try {
      projectId = validateCanvasProjectId(request?.headers.get("x-lhy-canvas-project")?.trim())
    } catch {
      throw new CanvasBackupRouteError("invalid-project-id", "Canvas project id is invalid", 400)
    }
    const options = projectId ? { projectId } : {}
    try {
      await cleanupExpiredRestoreStaging(options)
    } catch (error) {
      if (!isMissing(error)) throw error
    }
    return withNoStore(await operation(options))
  } catch (error) {
    return errorResponse(error)
  }
}

export function jsonResponse(value: unknown, status = 200) {
  return withNoStore(Response.json(value, { status }))
}

export function withNoStore(response: Response) {
  const headers = new Headers(response.headers)
  headers.set("Cache-Control", "no-store")
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export function errorResponse(error: unknown) {
  const mapped = mapError(error)
  return jsonResponse(
    { error: { code: mapped.code, message: GENERIC_MESSAGES[mapped.status] } },
    mapped.status
  )
}

export async function readRequestBytes(request: Request, maximumBytes: number) {
  const declared = request.headers.get("content-length")
  if (declared !== null) {
    if (!/^(?:0|[1-9][0-9]*)$/.test(declared)) {
      throw new CanvasBackupRouteError(
        "invalid-content-length",
        "Content-Length is invalid",
        400
      )
    }
    const declaredBytes = Number(declared)
    if (!Number.isSafeInteger(declaredBytes)) {
      throw new CanvasBackupRouteError(
        "invalid-content-length",
        "Content-Length is invalid",
        400
      )
    }
    if (declaredBytes > maximumBytes) {
      throw new CanvasBackupRouteError(
        "request-too-large",
        "Request exceeds the byte limit",
        413
      )
    }
  }

  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maximumBytes) {
        await reader.cancel().catch(() => undefined)
        throw new CanvasBackupRouteError(
          "request-too-large",
          "Request exceeds the byte limit",
          413
        )
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return new Uint8Array(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total))
}

export async function readJsonRequest(request: Request, maximumBytes: number) {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase()
  if (contentType !== "application/json" && !contentType?.endsWith("+json")) {
    throw new CanvasBackupRouteError(
      "invalid-content-type",
      "Content-Type must be JSON",
      400
    )
  }
  const bytes = await readRequestBytes(request, maximumBytes)
  if (bytes.byteLength === 0) {
    throw new CanvasBackupRouteError("invalid-json", "JSON body is empty", 400)
  }
  try {
    return JSON.parse(Buffer.from(bytes).toString("utf8")) as unknown
  } catch {
    throw new CanvasBackupRouteError("invalid-json", "JSON body is invalid", 400)
  }
}

export function parseStrictQuery<T>(
  request: Request,
  schema: z.ZodType<T>
): T {
  const parameters = new URL(request.url).searchParams
  const value: Record<string, string> = {}
  for (const key of new Set(parameters.keys())) {
    const all = parameters.getAll(key)
    if (all.length !== 1) {
      throw new CanvasBackupRouteError(
        "invalid-query",
        "Query parameters must not repeat",
        400
      )
    }
    value[key] = all[0]
  }
  return schema.parse(value)
}

export function safeContentDisposition(input: string) {
  let fileName = input.normalize("NFC")
  if (
    fileName.length < 1 ||
    fileName.length > 180 ||
    /[\u0000-\u001f\u007f\\/:*?"<>|]/.test(fileName) ||
    /[. ]$/.test(fileName) ||
    /^\.+$/.test(fileName)
  ) {
    fileName = "LHY-Canvas-backup.zip"
  }
  if (!/\.zip$/i.test(fileName)) fileName += ".zip"
  const ascii = fileName
    .replace(/[^A-Za-z0-9._ -]/g, "_")
    .replace(/^[. ]+|[. ]+$/g, "") || "LHY-Canvas-backup.zip"
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
}

export function assertSafeUploadFileName(input: string) {
  const normalized = input.normalize("NFC")
  const stem = normalized.replace(/\.zip$/i, "").split(".", 1)[0]
  if (
    input !== normalized ||
    normalized.length < 5 ||
    normalized.length > 180 ||
    !/\.zip$/i.test(normalized) ||
    /[\u0000-\u001f\u007f\\/:*?"<>|]/.test(normalized) ||
    /[. ]$/.test(normalized) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem)
  ) {
    throw new CanvasBackupRouteError(
      "invalid-upload-name",
      "Uploaded backup filename is invalid",
      400
    )
  }
  return normalized
}

function mapError(error: unknown): { code: string; status: number } {
  if (error instanceof z.ZodError || error instanceof SyntaxError) {
    return { code: "invalid-request", status: 400 }
  }
  if (error instanceof CanvasBackupRouteError) {
    return {
      code: safeErrorCode(error.code, "invalid-request"),
      status: normalizeStatus(error.status),
    }
  }
  if (
    error instanceof CanvasBackupStoreError ||
    error instanceof RestoreServiceError ||
    error instanceof BackupContractError ||
    error instanceof CanvasAssetError
  ) {
    const status = normalizeStatus(error.status)
    return {
      code: status === 500 && error.status !== 500
        ? "local-io-failed"
        : safeErrorCode(error.code, status === 500 ? "internal-error" : "request-failed"),
      status,
    }
  }
  if (error instanceof UserDataRootError) {
    return { code: "internal-error", status: 500 }
  }
  return { code: "internal-error", status: 500 }
}

function normalizeStatus(status: number) {
  if (EXPOSED_STATUSES.has(status)) return status
  if (status === 415) return 422
  return 500
}

function safeErrorCode(value: string, fallback: string) {
  return /^[a-z][a-z0-9-]{0,63}$/.test(value) ? value : fallback
}
