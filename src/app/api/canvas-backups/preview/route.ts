import { z } from "zod"

import { previewCanvasRestore } from "@/lib/canvas-backup/restore"

import {
  MAX_PREVIEW_REQUEST_BYTES,
  MAX_SMALL_JSON_REQUEST_BYTES,
  CanvasBackupRouteError,
  assertSafeUploadFileName,
  canvasBackupRoute,
  jsonResponse,
  readJsonRequest,
  readRequestBytes,
} from "../_shared"
import { validateSameOriginWrite } from "@/lib/server/request-security"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const hashSchema = z.string().regex(/^[a-f0-9]{64}$/)
const storedPreviewSchema = z
  .object({
    source: z.literal("stored"),
    backupId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,127}$/),
    browserBaseRevision: hashSchema,
    browserSafetyBackupId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,127}$/).optional(),
  })
  .strict()
const multipartFieldsSchema = z
  .object({
    browserBaseRevision: hashSchema,
    browserSafetyBackupId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,127}$/).optional(),
  })
  .strict()

export async function POST(request: Request) {
  const rejected = validateSameOriginWrite(request)
  if (rejected) return rejected

  return canvasBackupRoute(request, async (options) => {
    const contentType = request.headers.get("content-type") ?? ""
    const mediaType = contentType.split(";", 1)[0].trim().toLowerCase()
    if (mediaType === "application/json") {
      const input = storedPreviewSchema.parse(
        await readJsonRequest(request, MAX_SMALL_JSON_REQUEST_BYTES)
      )
      const preview = await previewCanvasRestore({
        source: { kind: "stored", backupId: input.backupId },
        browserBaseRevision: input.browserBaseRevision,
        browserSafetyBackupId: input.browserSafetyBackupId,
      }, options)
      return jsonResponse({ preview })
    }

    if (mediaType !== "multipart/form-data") {
      throw new CanvasBackupRouteError(
        "invalid-content-type",
        "Preview requires JSON or multipart form data",
        400
      )
    }
    const bytes = await readRequestBytes(request, MAX_PREVIEW_REQUEST_BYTES)
    const multipart = parseMultipartFormData(bytes, contentType)
    const allowed = new Set(["archive", "browserBaseRevision", "browserSafetyBackupId"])
    if (Array.from(multipart.keys()).some((key) => !allowed.has(key))) {
      throw new CanvasBackupRouteError(
        "invalid-multipart-field",
        "Multipart field is not allowed",
        400
      )
    }
    for (const key of allowed) {
      if ((multipart.get(key)?.length ?? 0) > 1) {
        throw new CanvasBackupRouteError(
          "duplicate-multipart-field",
          "Multipart fields must not repeat",
          400
        )
      }
    }

    const archive = multipart.get("archive")?.[0]
    if (!archive || archive.kind !== "file" || archive.bytes.byteLength < 1) {
      throw new CanvasBackupRouteError(
        "missing-archive",
        "Multipart request requires one archive file",
        400
      )
    }
    assertSafeUploadFileName(archive.fileName)
    if (archive.bytes.byteLength > MAX_PREVIEW_REQUEST_BYTES) {
      throw new CanvasBackupRouteError(
        "request-too-large",
        "Backup archive exceeds the upload limit",
        413
      )
    }
    const fields = multipartFieldsSchema.parse({
      browserBaseRevision: multipartString(multipart, "browserBaseRevision"),
      ...(multipart.has("browserSafetyBackupId")
        ? { browserSafetyBackupId: multipartString(multipart, "browserSafetyBackupId") }
        : {}),
    })
    const preview = await previewCanvasRestore({
      source: { kind: "upload", bytes: archive.bytes },
      browserBaseRevision: fields.browserBaseRevision,
      browserSafetyBackupId: fields.browserSafetyBackupId,
    }, options)
    return jsonResponse({ preview })
  })
}

type MultipartPart =
  | { readonly kind: "field"; readonly value: string }
  | {
      readonly kind: "file"
      readonly fileName: string
      readonly mimeType: string
      readonly bytes: Uint8Array
    }

function parseMultipartFormData(bytes: Uint8Array, contentType: string) {
  const boundaryMatch = /(?:^|;)\s*boundary=(?:"([^"]{1,200})"|([^;\s]{1,200}))/i.exec(contentType)
  const boundary = boundaryMatch?.[1] ?? boundaryMatch?.[2]
  if (!boundary || /[\r\n]/.test(boundary)) throw invalidMultipart()
  const delimiter = Buffer.from(`--${boundary}`)
  const input = Buffer.from(bytes)
  const result = new Map<string, MultipartPart[]>()
  let cursor = 0
  if (!input.subarray(0, delimiter.length).equals(delimiter)) throw invalidMultipart()
  cursor = delimiter.length

  while (true) {
    if (input.subarray(cursor, cursor + 2).equals(Buffer.from("--"))) {
      cursor += 2
      if (input.subarray(cursor, cursor + 2).equals(Buffer.from("\r\n"))) cursor += 2
      if (cursor !== input.length) throw invalidMultipart()
      return result
    }
    if (!input.subarray(cursor, cursor + 2).equals(Buffer.from("\r\n"))) {
      throw invalidMultipart()
    }
    cursor += 2
    const headerEnd = input.indexOf(Buffer.from("\r\n\r\n"), cursor)
    if (headerEnd < 0 || headerEnd - cursor > 16 * 1024) throw invalidMultipart()
    const headerText = input.subarray(cursor, headerEnd).toString("utf8")
    if (Buffer.byteLength(headerText, "utf8") !== headerEnd - cursor) throw invalidMultipart()
    const headers = parsePartHeaders(headerText)
    cursor = headerEnd + 4
    const nextDelimiter = input.indexOf(Buffer.concat([Buffer.from("\r\n"), delimiter]), cursor)
    if (nextDelimiter < 0) throw invalidMultipart()
    const partBytes = new Uint8Array(input.subarray(cursor, nextDelimiter))
    cursor = nextDelimiter + 2 + delimiter.length

    const disposition = headers.get("content-disposition")
    const match = /^form-data;\s*name="([A-Za-z][A-Za-z0-9_-]{0,63})"(?:;\s*filename="([^"\r\n]{1,180})")?$/i.exec(
      disposition ?? ""
    )
    if (!match) throw invalidMultipart()
    const name = match[1]
    const fileName = match[2]
    const entries = result.get(name) ?? []
    if (fileName !== undefined) {
      entries.push({
        kind: "file",
        fileName,
        mimeType: headers.get("content-type") ?? "application/octet-stream",
        bytes: partBytes,
      })
    } else {
      if (headers.has("content-type")) throw invalidMultipart()
      entries.push({ kind: "field", value: Buffer.from(partBytes).toString("utf8") })
    }
    result.set(name, entries)
  }
}

function parsePartHeaders(input: string) {
  const headers = new Map<string, string>()
  for (const line of input.split("\r\n")) {
    const match = /^([A-Za-z0-9-]{1,64}):[ \t]*([^\r\n]*)$/.exec(line)
    if (!match) throw invalidMultipart()
    const name = match[1].toLowerCase()
    if (headers.has(name)) throw invalidMultipart()
    headers.set(name, match[2].trim())
  }
  if (Array.from(headers.keys()).some((key) => !["content-disposition", "content-type"].includes(key))) {
    throw invalidMultipart()
  }
  return headers
}

function multipartString(input: Map<string, MultipartPart[]>, key: string) {
  const part = input.get(key)?.[0]
  if (!part || part.kind !== "field") throw new z.ZodError([])
  return part.value
}

function invalidMultipart() {
  return new CanvasBackupRouteError(
    "invalid-multipart",
    "Multipart body is invalid",
    400
  )
}
