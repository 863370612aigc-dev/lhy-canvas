import { createHash } from "node:crypto"

import { inflateSync, strToU8, zipSync, type Zippable } from "fflate"

import { detectMediaSignature } from "../canvas/media-signature"

import { validateArchiveEntryPath, validateCanvasAssetUrl } from "./paths"
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  BackupContractError,
  VERSION_METADATA_KEY,
  parseBackupManifest,
  stableStringify,
  type BackupAssetEntry,
  type BackupManifest,
  type BackupReason,
  type BackupVersionGraph,
  type MediaKind,
  type RuntimeImageVersion,
} from "./schema"
import {
  attachRuntimeVersionsToDocument,
  buildVersionGraph,
  computeCanvasRevision,
  normalizeDocumentScopeCanvas,
  parseVersionGraph,
  rehydrateRuntimeVersions,
  type CanvasDocument,
} from "./version-graph"
import {
  DEFAULT_BACKUP_LIMITS,
  resolveBackupLimits,
  scanZipMetadata,
  type BackupLimits,
  type ZipEntryMetadata,
  type ZipMetadata,
} from "./zip-metadata"

export type ResolvedLocalAsset =
  | Uint8Array
  | {
      bytes: Uint8Array
      mimeType?: string
      sha256?: string
    }

export type BrowserOwnedAssetByteMap = ReadonlyMap<string, ResolvedLocalAsset>

export type BuildCanvasBackupInput = {
  canvas: string | unknown
  versions?: readonly RuntimeImageVersion[]
  appVersion: string
  createdAt: string
  reason: BackupReason
  browserOwnedAssetBytes?: BrowserOwnedAssetByteMap
  resolveLocalAsset?: (url: string) => Promise<ResolvedLocalAsset> | ResolvedLocalAsset
  limits?: Partial<BackupLimits>
}

export type BuiltCanvasBackup = {
  bytes: Uint8Array
  manifest: BackupManifest
  canvas: CanvasDocument
  graph: BackupVersionGraph
}

export type InspectedCanvasBackup = {
  manifest: BackupManifest
  canvas: CanvasDocument
  graph: BackupVersionGraph
  revision: string
  assets: Map<string, Uint8Array>
  metadata: ZipMetadata
}

type CollectedAsset = {
  bytes: Uint8Array
  mime: SupportedMime
  kind: MediaKind
  extension: string
  sha256: string
  path: string
  archivedUrl: string
  originalUrl?: string
}

type SupportedMime =
  | "image/png"
  | "image/jpeg"
  | "image/gif"
  | "image/webp"
  | "image/avif"
  | "video/mp4"
  | "video/webm"

const ZIP_EPOCH = new Date(1980, 0, 1, 0, 0, 0)

export async function buildCanvasBackup(input: BuildCanvasBackupInput): Promise<BuiltCanvasBackup> {
  const limits = resolveBackupLimits(input.limits)
  const inputCanvas = normalizeDocumentScopeCanvas(input.canvas)
  enforceCanvasSize(inputCanvas, limits)
  const versions = input.versions ?? rehydrateRuntimeVersions(inputCanvas)
  let canvas = attachRuntimeVersionsToDocument(inputCanvas, versions)
  let graph = buildVersionGraph(canvas, versions)
  const expectedKinds = collectExpectedKinds(graph)
  const declaredMimes = collectDeclaredMimes(canvas)
  const sources = [...expectedKinds.keys()].sort(compareOrdinal)
  const preparedSources = preflightAssetSources(sources, input)
  const resolvedBySource = new Map<string, CollectedAsset>()
  const collectedByPath = new Map<string, CollectedAsset>()

  for (const source of sources) {
    const kind = expectedKinds.get(source)!
    const resolved = await resolveAssetSource(
      source,
      kind,
      declaredMimes.get(source),
      preparedSources.get(source)!,
      input.resolveLocalAsset,
      limits
    )
    const existing = collectedByPath.get(resolved.path)
    if (existing) {
      if (existing.mime !== resolved.mime || !equalBytes(existing.bytes, resolved.bytes)) {
        throw new BackupContractError("asset-hash-collision", "Backup asset hash collision detected")
      }
      if (!existing.originalUrl && resolved.originalUrl) existing.originalUrl = resolved.originalUrl
      resolvedBySource.set(source, existing)
    } else {
      collectedByPath.set(resolved.path, resolved)
      resolvedBySource.set(source, resolved)
    }
  }

  canvas = rewriteCanvasSources(canvas, resolvedBySource)
  graph = rewriteGraphSources(graph, resolvedBySource)
  canvas = normalizeDocumentScopeCanvas(canvas)
  graph = parseVersionGraph(graph)
  enforceCanvasSize(canvas, limits)
  const revision = computeCanvasRevision(canvas, graph)
  const canvasBytes = strToU8(stableStringify(canvas))
  const graphBytes = strToU8(stableStringify(graph))
  const assets = [...collectedByPath.values()]
    .sort((left, right) => compareOrdinal(left.path, right.path))
    .map<BackupAssetEntry>((asset) => ({
      path: asset.path,
      sha256: asset.sha256,
      bytes: asset.bytes.length,
      mime: asset.mime,
      kind: asset.kind,
      ...(asset.originalUrl ? { originalUrl: asset.originalUrl } : {}),
    }))
  const manifest = parseBackupManifest({
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    appVersion: input.appVersion,
    createdAt: input.createdAt,
    reason: input.reason,
    revision,
    canvas: { path: "canvas.tldr", sha256: hashBytes(canvasBytes), bytes: canvasBytes.length },
    versions: {
      path: "versions.json",
      sha256: hashBytes(graphBytes),
      bytes: graphBytes.length,
    },
    assets,
  })
  const manifestBytes = strToU8(stableStringify(manifest))
  const expanded =
    manifestBytes.length +
    canvasBytes.length +
    graphBytes.length +
    [...collectedByPath.values()].reduce((sum, asset) => sum + asset.bytes.length, 0)
  const fileCount = 3 + collectedByPath.size
  if (fileCount > limits.maxFiles) {
    throw new BackupContractError("file-count-limit", "Backup archive contains too many files", 413)
  }
  if (expanded > limits.maxExpandedBytes) {
    throw new BackupContractError(
      "expanded-size-limit",
      "Backup expanded size exceeds the limit",
      413
    )
  }
  for (const bytes of [manifestBytes, canvasBytes, graphBytes, ...[...collectedByPath.values()].map((asset) => asset.bytes)]) {
    if (bytes.length > limits.maxEntryBytes) {
      throw new BackupContractError("entry-size-limit", "Backup entry exceeds the size limit", 413)
    }
  }

  const zipInput: Zippable = {
    "manifest.json": zipEntry(manifestBytes),
    "canvas.tldr": zipEntry(canvasBytes),
    "versions.json": zipEntry(graphBytes),
  }
  for (const asset of collectedByPath.values()) zipInput[asset.path] = zipEntry(asset.bytes)
  const bytes = zipSync(zipInput)
  scanZipMetadata(bytes, limits)
  return { bytes, manifest, canvas, graph }
}

export function inspectCanvasBackup(
  archive: Uint8Array,
  limitOverrides: Partial<BackupLimits> = {}
): InspectedCanvasBackup {
  const limits = resolveBackupLimits(limitOverrides)
  const metadata = scanZipMetadata(archive, limits)
  const files = inflateVerifiedEntries(archive, metadata.entries)
  const manifestBytes = files.get("manifest.json")
  if (!manifestBytes) {
    throw new BackupContractError("manifest-missing", "Backup manifest is missing")
  }
  const manifest = parseBackupManifest(parseJsonFile(manifestBytes, "manifest-invalid"))
  validateManifestPaths(manifest)
  const expectedPaths = new Set([
    "manifest.json",
    manifest.canvas.path,
    manifest.versions.path,
    ...manifest.assets.map((asset) => asset.path),
  ])
  if (expectedPaths.size !== 3 + manifest.assets.length || expectedPaths.size !== files.size) {
    throw new BackupContractError("archive-entry-set", "Backup archive entries do not match the manifest")
  }
  for (const path of files.keys()) {
    if (!expectedPaths.has(path)) {
      throw new BackupContractError("archive-entry-set", "Backup archive entries do not match the manifest")
    }
  }

  const canvasBytes = requireContentEntry(files, manifest.canvas, "canvas")
  const graphBytes = requireContentEntry(files, manifest.versions, "versions")
  if (canvasBytes.length > limits.maxCanvasBytes) {
    throw new BackupContractError("canvas-size-limit", "Canvas exceeds the size limit", 413)
  }
  const rawCanvas = parseJsonFile(canvasBytes, "invalid-canvas")
  const canvas = normalizeDocumentScopeCanvas(rawCanvas)
  if (stableStringify(rawCanvas) !== stableStringify(canvas)) {
    throw new BackupContractError("invalid-canvas", "Archived canvas is not canonical document data")
  }
  const rawGraph = parseJsonFile(graphBytes, "graph-invalid")
  const graph = parseVersionGraph(rawGraph)
  if (stableStringify(rawGraph) !== stableStringify(graph)) {
    throw new BackupContractError("graph-invalid", "Archived version graph is not canonical")
  }
  const rebuiltGraph = buildVersionGraph(canvas, rehydrateRuntimeVersions(canvas))
  if (stableStringify(rebuiltGraph) !== stableStringify(graph)) {
    throw new BackupContractError("graph-canvas-mismatch", "Canvas and version graph disagree")
  }

  const assets = new Map<string, Uint8Array>()
  const manifestByUrl = new Map<string, BackupAssetEntry>()
  for (const asset of manifest.assets) {
    const bytes = files.get(asset.path)
    if (!bytes) {
      throw new BackupContractError("archive-entry-set", "Backup archive entry is missing")
    }
    if (bytes.length !== asset.bytes || hashBytes(bytes) !== asset.sha256) {
      throw new BackupContractError("asset-hash-mismatch", "Backup asset integrity check failed")
    }
    if (looksLikeSvg(bytes)) {
      throw new BackupContractError(
        "requires-rasterization",
        "SVG media must be rasterized to PNG before backup"
      )
    }
    const detected = sniffMedia(bytes)
    if (!detected || detected.mime !== asset.mime || detected.kind !== asset.kind) {
      throw new BackupContractError("asset-mime-mismatch", "Backup asset media type is invalid")
    }
    const expectedPath = `assets/${asset.sha256}.${detected.extension}`
    if (asset.path !== expectedPath) {
      throw new BackupContractError("asset-path-mismatch", "Backup asset path is invalid")
    }
    if (asset.originalUrl) validateCanvasAssetUrl(asset.originalUrl)
    const archivedUrl = `/canvas-assets/${asset.sha256}.${detected.extension}`
    if (manifestByUrl.has(archivedUrl)) {
      throw new BackupContractError("archive-entry-set", "Backup manifest contains duplicate assets")
    }
    manifestByUrl.set(archivedUrl, asset)
    assets.set(asset.path, bytes)
  }

  const referencedUrls = new Set<string>()
  for (const reference of graph.mediaReferences) {
    validateArchivedMediaSource(reference.src, reference.kind, manifestByUrl)
    referencedUrls.add(reference.src)
  }
  for (const version of graph.versions) {
    if (!version.src) continue
    validateArchivedMediaSource(version.src, version.kind, manifestByUrl)
    referencedUrls.add(version.src)
  }
  if (referencedUrls.size !== manifest.assets.length) {
    throw new BackupContractError("asset-orphan", "Backup contains an unreferenced asset")
  }

  const revision = computeCanvasRevision(canvas, graph)
  if (revision !== manifest.revision) {
    throw new BackupContractError("revision-mismatch", "Backup revision does not match its contents")
  }
  return { manifest, canvas, graph, revision, assets, metadata }
}

function collectExpectedKinds(graph: BackupVersionGraph) {
  const result = new Map<string, MediaKind>()
  for (const item of [...graph.versions, ...graph.mediaReferences]) {
    if (!("src" in item) || !item.src) continue
    const prior = result.get(item.src)
    if (prior && prior !== item.kind) {
      throw new BackupContractError("asset-kind-conflict", "Asset is used as incompatible media kinds")
    }
    result.set(item.src, item.kind)
  }
  return result
}

function collectDeclaredMimes(canvas: CanvasDocument) {
  const result = new Map<string, Set<string>>()
  for (const record of canvas.records) {
    if (record.typeName !== "asset" || !isRecord(record.props)) continue
    const src = record.props.src
    const mime = record.props.mimeType
    if (typeof src !== "string" || typeof mime !== "string" || !mime) continue
    const values = result.get(src) ?? new Set<string>()
    values.add(mime.toLocaleLowerCase("en-US"))
    result.set(src, values)
  }
  return result
}

type PreparedAssetSource =
  | { type: "data"; value: NormalizedResolvedAsset }
  | { type: "blob"; value: NormalizedResolvedAsset }
  | { type: "local" }

type NormalizedResolvedAsset = {
  bytes: Uint8Array
  mimeType?: string
  sha256?: string
}

function preflightAssetSources(
  sources: readonly string[],
  input: Pick<BuildCanvasBackupInput, "browserOwnedAssetBytes" | "resolveLocalAsset">
) {
  const classifications = new Map<string, PreparedAssetSource["type"]>()

  for (const source of sources) {
    if (/^https?:\/\//i.test(source)) {
      throw new BackupContractError("remote-asset", "Remote assets cannot be backed up")
    }
    if (/^data:/i.test(source)) {
      classifications.set(source, "data")
      continue
    }
    if (/^blob:.+/i.test(source)) {
      classifications.set(source, "blob")
      continue
    }
    if (source.startsWith("/canvas-assets/")) {
      validateCanvasAssetUrl(source)
      classifications.set(source, "local")
      continue
    }
    throw new BackupContractError("unsupported-asset-source", "Asset source is not supported")
  }

  const prepared = new Map<string, PreparedAssetSource>()
  for (const source of sources) {
    const type = classifications.get(source)!
    if (type === "data") {
      const parsed = parseDataUrl(source)
      if (!parsed) {
        throw new BackupContractError("unsupported-asset-source", "Asset source is not supported")
      }
      prepared.set(source, { type, value: { bytes: parsed.bytes, mimeType: parsed.mime } })
      continue
    }
    if (type === "blob") {
      const supplied = input.browserOwnedAssetBytes?.get(source)
      if (supplied === undefined) {
        throw new BackupContractError(
          "unresolved-embedded-asset",
          "Browser-owned asset bytes were not supplied"
        )
      }
      prepared.set(source, {
        type,
        value: normalizeResolvedAsset(
          supplied,
          "unresolved-embedded-asset",
          "Browser-owned asset bytes were not supplied"
        ),
      })
      continue
    }
    if (!input.resolveLocalAsset) {
      throw new BackupContractError("unresolved-asset", "Local canvas asset could not be resolved")
    }
    prepared.set(source, { type })
  }
  return prepared
}

async function resolveAssetSource(
  source: string,
  expectedKind: MediaKind,
  recordMimes: Set<string> | undefined,
  prepared: PreparedAssetSource,
  resolver: BuildCanvasBackupInput["resolveLocalAsset"],
  limits: BackupLimits
): Promise<CollectedAsset> {
  let bytes: Uint8Array
  let declaredMime: string | undefined
  let declaredSha256: string | undefined
  let originalUrl: string | undefined
  if (prepared.type === "data" || prepared.type === "blob") {
    bytes = prepared.value.bytes
    declaredMime = prepared.value.mimeType
    declaredSha256 = prepared.value.sha256
  } else {
    let resolved: ResolvedLocalAsset
    try {
      resolved = await resolver!(source)
    } catch {
      throw new BackupContractError("unresolved-asset", "Local canvas asset could not be resolved")
    }
    const normalized = normalizeResolvedAsset(
      resolved,
      "unresolved-asset",
      "Local canvas asset could not be resolved"
    )
    bytes = normalized.bytes
    declaredMime = normalized.mimeType
    declaredSha256 = normalized.sha256
    originalUrl = source
  }

  if (bytes.length > limits.maxEntryBytes) {
    throw new BackupContractError("entry-size-limit", "Backup asset exceeds the size limit", 413)
  }
  const declared = new Set(
    [declaredMime, ...(recordMimes ?? [])]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.split(";", 1)[0].trim().toLocaleLowerCase("en-US"))
  )
  const sha256 = hashBytes(bytes)
  if (
    declaredSha256 !== undefined &&
    (!/^[a-f0-9]{64}$/.test(declaredSha256) || declaredSha256 !== sha256)
  ) {
    throw new BackupContractError("asset-hash-mismatch", "Backup asset integrity check failed")
  }
  if (declared.has("image/svg+xml") || looksLikeSvg(bytes)) {
    throw new BackupContractError(
      "requires-rasterization",
      "SVG media must be rasterized to PNG before backup"
    )
  }
  const detected = sniffMedia(bytes)
  if (!detected || detected.kind !== expectedKind) {
    throw new BackupContractError("asset-mime-mismatch", "Backup asset media type is invalid")
  }
  if (declared.size > 0 && [...declared].some((mime) => mime !== detected.mime)) {
    throw new BackupContractError("asset-mime-mismatch", "Backup asset media type is invalid")
  }
  const path = `assets/${sha256}.${detected.extension}`
  return {
    bytes,
    mime: detected.mime,
    kind: detected.kind,
    extension: detected.extension,
    sha256,
    path,
    archivedUrl: `/canvas-assets/${sha256}.${detected.extension}`,
    ...(originalUrl ? { originalUrl } : {}),
  }
}

function normalizeResolvedAsset(
  resolved: ResolvedLocalAsset,
  code: string,
  message: string
): NormalizedResolvedAsset {
  if (resolved instanceof Uint8Array) return { bytes: resolved }
  if (!isRecord(resolved) || !(resolved.bytes instanceof Uint8Array)) {
    throw new BackupContractError(code, message)
  }
  return {
    bytes: resolved.bytes,
    ...(typeof resolved.mimeType === "string" ? { mimeType: resolved.mimeType } : {}),
    ...(typeof resolved.sha256 === "string" ? { sha256: resolved.sha256 } : {}),
  }
}

function rewriteCanvasSources(
  input: CanvasDocument,
  assets: Map<string, CollectedAsset>
): CanvasDocument {
  const canvas = JSON.parse(stableStringify(input)) as CanvasDocument
  for (const record of canvas.records) {
    if (record.typeName === "asset" && isRecord(record.props)) {
      const source = record.props.src
      if (typeof source === "string" && assets.has(source)) {
        record.props.src = assets.get(source)!.archivedUrl
        record.props.mimeType = assets.get(source)!.mime
      }
    }
    if (record.id === "document:document" && isRecord(record.meta)) {
      const payload = record.meta[VERSION_METADATA_KEY]
      if (isRecord(payload) && Array.isArray(payload.versions)) {
        for (const version of payload.versions) {
          if (!isRecord(version) || typeof version.src !== "string") continue
          const asset = assets.get(version.src)
          if (asset) version.src = asset.archivedUrl
        }
      }
    }
  }
  return canvas
}

function rewriteGraphSources(
  input: BackupVersionGraph,
  assets: Map<string, CollectedAsset>
): BackupVersionGraph {
  const graph = JSON.parse(stableStringify(input)) as BackupVersionGraph
  for (const version of graph.versions) {
    if (version.src && assets.has(version.src)) version.src = assets.get(version.src)!.archivedUrl
  }
  for (const reference of graph.mediaReferences) {
    if (assets.has(reference.src)) reference.src = assets.get(reference.src)!.archivedUrl
  }
  return graph
}

function validateManifestPaths(manifest: BackupManifest) {
  if (manifest.canvas.path !== "canvas.tldr" || manifest.versions.path !== "versions.json") {
    throw new BackupContractError("manifest-invalid", "Backup manifest content paths are invalid")
  }
  for (const entry of [manifest.canvas, manifest.versions, ...manifest.assets]) {
    validateArchiveEntryPath(entry.path)
  }
  for (const asset of manifest.assets) {
    if (!asset.path.startsWith("assets/") || asset.path.split("/").length !== 2) {
      throw new BackupContractError("manifest-invalid", "Backup manifest asset path is invalid")
    }
  }
}

function requireContentEntry(
  files: Map<string, Uint8Array>,
  entry: { path: string; sha256: string; bytes: number },
  kind: "canvas" | "versions"
) {
  const bytes = files.get(entry.path)
  if (!bytes || bytes.length !== entry.bytes || hashBytes(bytes) !== entry.sha256) {
    throw new BackupContractError(`${kind}-hash-mismatch`, `Backup ${kind} integrity check failed`)
  }
  return bytes
}

function inflateVerifiedEntries(archive: Uint8Array, entries: ZipEntryMetadata[]) {
  const files = new Map<string, Uint8Array>()
  for (const entry of entries) {
    const compressed = archive.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize)
    let bytes: Uint8Array
    try {
      bytes =
        entry.compressionMethod === 0
          ? compressed.slice()
          : inflateSync(compressed, { out: new Uint8Array(entry.uncompressedSize) })
    } catch {
      throw new BackupContractError("archive-inflate-failed", "Backup entry could not be expanded")
    }
    if (bytes.length !== entry.uncompressedSize || crc32(bytes) !== entry.crc32) {
      throw new BackupContractError("archive-crc-mismatch", "Backup entry integrity check failed")
    }
    files.set(entry.path, bytes)
  }
  return files
}

function validateArchivedMediaSource(
  source: string,
  kind: MediaKind,
  manifestByUrl: Map<string, BackupAssetEntry>
) {
  validateCanvasAssetUrl(source)
  const asset = manifestByUrl.get(source)
  if (!asset || asset.kind !== kind) {
    throw new BackupContractError("asset-closure", "Backup media reference is not closed")
  }
}

function enforceCanvasSize(canvas: CanvasDocument, limits: BackupLimits) {
  if (strToU8(stableStringify(canvas)).length > limits.maxCanvasBytes) {
    throw new BackupContractError("canvas-size-limit", "Canvas exceeds the size limit", 413)
  }
}

function parseJsonFile(bytes: Uint8Array, code: string) {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown
  } catch {
    throw new BackupContractError(code, "Backup JSON entry is invalid")
  }
}

function parseDataUrl(source: string) {
  const match = source.match(/^data:([^;,]+);base64,([A-Za-z0-9+/]*={0,2})$/)
  if (!match) return null
  let buffer: Buffer
  try {
    buffer = Buffer.from(match[2], "base64")
  } catch {
    throw new BackupContractError("invalid-data-url", "Embedded media data is invalid")
  }
  if (buffer.toString("base64") !== match[2]) {
    throw new BackupContractError("invalid-data-url", "Embedded media data is invalid")
  }
  return {
    mime: match[1].toLocaleLowerCase("en-US"),
    bytes: Uint8Array.from(buffer),
  }
}

function sniffMedia(bytes: Uint8Array):
  | { mime: SupportedMime; kind: MediaKind; extension: string }
  | null {
  const detected = detectMediaSignature(bytes)
  if (!detected || detected.mimeType === "video/quicktime") return null
  return {
    extension: detected.extension,
    kind: detected.kind,
    mime: detected.mimeType,
  }
}

function looksLikeSvg(bytes: Uint8Array) {
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 1024)))
    .replace(/^\uFEFF/, "")
    .trimStart()
  return /^(?:<\?xml[^>]*>\s*)?<svg(?:\s|>)/i.test(head)
}

function zipEntry(bytes: Uint8Array): [Uint8Array, { level: 6; mtime: Date; os: 0 }] {
  return [bytes, { level: 6, mtime: ZIP_EPOCH, os: 0 }]
}


function equalBytes(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

const CRC32_TABLE = new Uint32Array(
  Array.from({ length: 256 }, (_, value) => {
    let crc = value
    for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
    return crc >>> 0
  })
)

function compareOrdinal(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0
}

function hashBytes(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex")
}

export { DEFAULT_BACKUP_LIMITS }
