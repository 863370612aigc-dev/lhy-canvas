import { createHash } from "node:crypto"

import { z } from "zod"

import {
  compareUntouchedBrowserCanvas,
  publishCurrentCanvas,
  readCurrentCanvasState,
  type BrowserCanvasCandidate,
} from "@/lib/canvas-backup/current-state"
import {
  readPendingCanvasRestore,
  RestoreServiceError,
} from "@/lib/canvas-backup/restore"

import {
  MAX_STATE_REQUEST_BYTES,
  canvasBackupRoute,
  jsonResponse,
  readJsonRequest,
} from "../_shared"
import { validateSameOriginWrite } from "@/lib/server/request-security"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const hashSchema = z.string().regex(/^[a-f0-9]{64}$/)
const mediaMimeSchema = z.enum([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "video/mp4",
  "video/webm",
])

const runtimeVersionSchema = z
  .object({
    versionId: z.string().min(1).max(200),
    parentVersionId: z.string().min(1).max(200).optional(),
    prompt: z.string().max(100_000),
    feedback: z.string().max(100_000).optional(),
    src: z.string().min(1).max(MAX_STATE_REQUEST_BYTES),
    width: z.number().finite().positive().max(1_000_000),
    height: z.number().finite().positive().max(1_000_000),
    createdAt: z.iso.datetime(),
  })
  .strict()

const browserOwnedAssetSchema = z
  .object({
    url: z.string().min(6).max(2_048).regex(/^blob:[^\u0000-\u001f]+$/i),
    mimeType: mediaMimeSchema,
    bytesBase64: z.string().min(1).max(MAX_STATE_REQUEST_BYTES),
    sha256: hashSchema.optional(),
  })
  .strict()

const canvasSchema = z.union([
  z.string().min(1).max(MAX_STATE_REQUEST_BYTES),
  z.record(z.string(), z.unknown()),
])

const browserCandidateSchema = z
  .object({
    canvas: canvasSchema,
    versions: z.array(runtimeVersionSchema).max(2_048).optional(),
    browserOwnedAssets: z.array(browserOwnedAssetSchema).max(2_048).optional(),
  })
  .strict()

const stateRequestSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("compare"),
      browser: browserCandidateSchema.nullable(),
    })
    .strict(),
  z
    .object({
      action: z.literal("publish"),
      browser: browserCandidateSchema,
      baseRevision: hashSchema.nullable(),
      acknowledgement: z.enum(["browser-new", "browser-wins", "restore"]).optional(),
    })
    .strict(),
])

export async function GET(request: Request) {
  return canvasBackupRoute(request, async (options) => {
    const [state, pendingRestore] = await Promise.all([
      readCurrentCanvasState(options),
      readPendingCanvasRestore(options),
    ])
    return jsonResponse({ state, pendingRestore })
  })
}

export async function PUT(request: Request) {
  const rejected = validateSameOriginWrite(request)
  if (rejected) return rejected

  return canvasBackupRoute(request, async (options) => {
    const input = stateRequestSchema.parse(
      await readJsonRequest(request, MAX_STATE_REQUEST_BYTES)
    )
    if (await readPendingCanvasRestore(options)) {
      throw new RestoreServiceError(
        "restore-locked",
        "Canvas writes are blocked while restore is pending",
        423
      )
    }

    if (input.action === "compare") {
      const comparison = await compareUntouchedBrowserCanvas(
        input.browser ? toServiceCandidate(input.browser) : null,
        options,
      )
      return jsonResponse({ comparison })
    }

    const state = await publishCurrentCanvas({
      baseRevision: input.baseRevision,
      acknowledgement: input.acknowledgement,
      ...toServiceCandidate(input.browser),
    }, options)
    return jsonResponse({ state })
  })
}

function toServiceCandidate(
  input: z.infer<typeof browserCandidateSchema>
): BrowserCanvasCandidate {
  const browserOwnedAssetBytes = new Map<
    string,
    { bytes: Uint8Array; mimeType: string; sha256?: string }
  >()
  for (const asset of input.browserOwnedAssets ?? []) {
    if (browserOwnedAssetBytes.has(asset.url)) {
      throw new z.ZodError([])
    }
    const bytes = decodeBase64(asset.bytesBase64)
    if (asset.sha256) {
      const actual = createHash("sha256").update(bytes).digest("hex")
      if (actual !== asset.sha256) throw new z.ZodError([])
    }
    browserOwnedAssetBytes.set(asset.url, {
      bytes,
      mimeType: asset.mimeType,
      ...(asset.sha256 ? { sha256: asset.sha256 } : {}),
    })
  }
  return {
    canvas: input.canvas,
    versions: input.versions,
    ...(browserOwnedAssetBytes.size > 0 ? { browserOwnedAssetBytes } : {}),
  }
}

function decodeBase64(value: string) {
  if (
    value.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  ) {
    throw new z.ZodError([])
  }
  const bytes = Buffer.from(value, "base64")
  if (bytes.toString("base64") !== value) throw new z.ZodError([])
  return new Uint8Array(bytes)
}
