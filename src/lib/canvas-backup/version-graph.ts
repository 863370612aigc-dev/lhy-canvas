import {
  BACKUP_SCHEMA_VERSION,
  BackupContractError,
  VERSION_METADATA_KEY,
  VERSION_METADATA_SCHEMA_VERSION,
  isPlainObject,
  sha256Hex,
  stableStringify,
  type BackupMediaReference,
  type BackupVersionGraph,
  type BackupVersionNode,
  type RuntimeImageVersion,
} from "./schema"

const DOCUMENT_SCOPE_RECORD_TYPES = new Set(["document", "page", "shape", "asset", "binding"])

export type CanvasRecord = Record<string, unknown> & {
  id: string
  typeName: string
}

export type CanvasDocument = {
  tldrawFileFormatVersion: number
  schema: unknown
  records: CanvasRecord[]
}

export function normalizeDocumentScopeCanvas(input: string | unknown): CanvasDocument {
  const parsed = parseCanvasInput(input)
  const usedAssets = new Set<string>()
  const documentRecords: CanvasRecord[] = []
  const ids = new Set<string>()

  for (const candidate of parsed.records) {
    if (!isPlainObject(candidate)) {
      throw new BackupContractError("invalid-canvas", "Canvas contains an invalid record")
    }
    const id = candidate.id
    const typeName = candidate.typeName
    if (typeof id !== "string" || !id || typeof typeName !== "string" || !typeName) {
      throw new BackupContractError("invalid-canvas", "Canvas contains an invalid record")
    }
    if (!DOCUMENT_SCOPE_RECORD_TYPES.has(typeName)) continue
    if (ids.has(id)) {
      throw new BackupContractError("invalid-canvas", "Canvas contains duplicate record IDs")
    }
    ids.add(id)
    const record = cloneJson(candidate) as CanvasRecord
    documentRecords.push(record)
    if (typeName === "shape" && isPlainObject(record.props)) {
      const assetId = record.props.assetId
      if (typeof assetId === "string" && assetId) usedAssets.add(assetId)
    }
  }

  const records = documentRecords
    .filter((record) => record.typeName !== "asset" || usedAssets.has(record.id))
    .sort((left, right) => compareOrdinal(left.id, right.id))
  const documents = records.filter((record) => record.typeName === "document")
  if (documents.length !== 1 || documents[0].id !== "document:document") {
    throw new BackupContractError("invalid-canvas", "Canvas document record is missing or duplicated")
  }
  normalizeEmbeddedMetadata(documents[0])

  return cloneJson({
    tldrawFileFormatVersion: parsed.tldrawFileFormatVersion,
    schema: parsed.schema,
    records,
  }) as CanvasDocument
}

export function canonicalizeRuntimeVersions(
  input: readonly RuntimeImageVersion[]
): RuntimeImageVersion[] {
  if (!Array.isArray(input)) {
    throw new BackupContractError("graph-invalid", "Runtime version metadata is invalid")
  }
  const seen = new Set<string>()
  const versions = input.map((candidate) => {
    if (!isPlainObject(candidate)) {
      throw new BackupContractError("graph-invalid", "Runtime version metadata is invalid")
    }
    const allowed = new Set([
      "versionId",
      "parentVersionId",
      "prompt",
      "feedback",
      "src",
      "width",
      "height",
      "createdAt",
    ])
    if (Object.keys(candidate).some((key) => !allowed.has(key))) {
      throw new BackupContractError("graph-invalid", "Runtime version metadata is invalid")
    }
    const versionId = requireString(candidate.versionId, "graph-invalid")
    if (seen.has(versionId)) {
      throw new BackupContractError("graph-duplicate", "Version graph contains duplicate IDs")
    }
    seen.add(versionId)
    const prompt = requireStringValue(candidate.prompt, "graph-invalid")
    const src = requireString(candidate.src, "graph-invalid")
    const width = requirePositiveNumber(candidate.width)
    const height = requirePositiveNumber(candidate.height)
    const createdAt = requireIsoDate(candidate.createdAt)
    const version: RuntimeImageVersion = {
      versionId,
      prompt,
      src,
      width,
      height,
      createdAt,
    }
    if (candidate.parentVersionId !== undefined) {
      version.parentVersionId = requireString(candidate.parentVersionId, "graph-invalid")
    }
    if (candidate.feedback !== undefined) {
      version.feedback = requireStringValue(candidate.feedback, "graph-invalid")
    }
    return version
  })
  return versions.sort((left, right) => compareOrdinal(left.versionId, right.versionId))
}

export function attachRuntimeVersionsToDocument(
  input: string | unknown,
  versions: readonly RuntimeImageVersion[]
): CanvasDocument {
  const canvas = normalizeDocumentScopeCanvas(input)
  const document = canvas.records.find((record) => record.id === "document:document")!
  const meta = isPlainObject(document.meta) ? document.meta : {}
  document.meta = {
    ...meta,
    [VERSION_METADATA_KEY]: {
      schemaVersion: VERSION_METADATA_SCHEMA_VERSION,
      versions: canonicalizeRuntimeVersions(versions),
    },
  }
  return normalizeDocumentScopeCanvas(canvas)
}

export function rehydrateRuntimeVersions(input: string | unknown): RuntimeImageVersion[] {
  const canvas = normalizeDocumentScopeCanvas(input)
  const document = canvas.records.find((record) => record.id === "document:document")!
  const meta = isPlainObject(document.meta) ? document.meta : null
  const payload = meta?.[VERSION_METADATA_KEY]
  if (payload === undefined) return []
  return parseMetadataPayload(payload).versions
}

export function buildVersionGraph(
  input: string | unknown,
  runtimeInput?: readonly RuntimeImageVersion[]
): BackupVersionGraph {
  const canvas = normalizeDocumentScopeCanvas(input)
  const runtimeVersions = canonicalizeRuntimeVersions(
    runtimeInput === undefined ? rehydrateRuntimeVersions(canvas) : runtimeInput
  )
  const nodes = new Map<string, BackupVersionNode>()
  const assets = new Map(
    canvas.records
      .filter((record) => record.typeName === "asset")
      .map((record) => [record.id, record] as const)
  )
  const references: BackupMediaReference[] = []

  for (const version of runtimeVersions) {
    nodes.set(version.versionId, {
      versionId: version.versionId,
      ...(version.parentVersionId ? { parentVersionId: version.parentVersionId } : {}),
      prompt: version.prompt,
      ...(version.feedback !== undefined ? { feedback: version.feedback } : {}),
      src: version.src,
      width: version.width,
      height: version.height,
      createdAt: version.createdAt,
      kind: "image",
      origin: version.versionId.startsWith("imported-") ? "imported" : "runtime",
    })
  }

  for (const shape of canvas.records) {
    if (shape.typeName !== "shape" || (shape.type !== "image" && shape.type !== "video")) {
      continue
    }
    const kind = shape.type
    const props = isPlainObject(shape.props) ? shape.props : null
    const shapeMeta = isPlainObject(shape.meta) ? shape.meta : {}
    const assetId = props && typeof props.assetId === "string" ? props.assetId : ""
    const asset = assets.get(assetId)
    if (!asset || !isPlainObject(asset.props)) {
      throw new BackupContractError("graph-asset-missing", "Media shape asset is missing")
    }
    if (asset.type !== kind) {
      throw new BackupContractError("graph-asset-mismatch", "Media shape and asset kinds disagree")
    }
    const assetMeta = isPlainObject(asset.meta) ? asset.meta : {}
    const src = requireString(asset.props.src, "graph-asset-missing")
    const recordedVersionId =
      stringOrUndefined(shapeMeta.versionId) ?? stringOrUndefined(assetMeta.versionId)
    const versionId = recordedVersionId ?? `external:${shape.id}`
    const recordedParent = stringOrUndefined(shapeMeta.parentVersionId)
    const existing = nodes.get(versionId)

    if (existing) {
      if (existing.kind !== kind || (existing.src !== undefined && existing.src !== src)) {
        throw new BackupContractError("graph-conflict", "Version and canvas media disagree")
      }
      if (
        recordedParent !== undefined &&
        existing.parentVersionId !== undefined &&
        existing.parentVersionId !== recordedParent
      ) {
        throw new BackupContractError("graph-conflict", "Version parent relationships disagree")
      }
      if (existing.parentVersionId === undefined && recordedParent !== undefined) {
        existing.parentVersionId = recordedParent
      }
    } else {
      const prompt = props && typeof props.altText === "string" ? props.altText : undefined
      const width = positiveNumberOrUndefined(asset.props.w)
      const height = positiveNumberOrUndefined(asset.props.h)
      nodes.set(versionId, {
        versionId,
        ...(recordedParent ? { parentVersionId: recordedParent } : {}),
        ...(prompt !== undefined ? { prompt } : {}),
        src,
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        kind,
        origin: versionId.startsWith("external:")
          ? "legacy"
          : versionId.startsWith("imported-")
            ? "imported"
            : "record",
      })
    }

    references.push({ recordId: shape.id, assetId, versionId, kind, src })
  }

  for (const node of [...nodes.values()]) {
    if (node.parentVersionId && !nodes.has(node.parentVersionId)) {
      nodes.set(node.parentVersionId, {
        versionId: node.parentVersionId,
        kind: node.kind,
        origin: "missing-parent",
      })
    }
  }

  validateGraphTopology(nodes, references)
  return canonicalizeGraph({
    schemaVersion: BACKUP_SCHEMA_VERSION,
    versions: [...nodes.values()],
    mediaReferences: references,
  })
}

export function parseVersionGraph(input: unknown): BackupVersionGraph {
  if (!isPlainObject(input) || input.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new BackupContractError("graph-invalid", "Version graph is invalid")
  }
  if (!Array.isArray(input.versions) || !Array.isArray(input.mediaReferences)) {
    throw new BackupContractError("graph-invalid", "Version graph is invalid")
  }
  if (Object.keys(input).some((key) => !["schemaVersion", "versions", "mediaReferences"].includes(key))) {
    throw new BackupContractError("graph-invalid", "Version graph is invalid")
  }

  const versions = input.versions.map(parseVersionNode)
  const mediaReferences = input.mediaReferences.map(parseMediaReference)
  const nodes = new Map<string, BackupVersionNode>()
  for (const version of versions) {
    if (nodes.has(version.versionId)) {
      throw new BackupContractError("graph-duplicate", "Version graph contains duplicate IDs")
    }
    nodes.set(version.versionId, version)
  }
  validateGraphTopology(nodes, mediaReferences)
  return canonicalizeGraph({ schemaVersion: BACKUP_SCHEMA_VERSION, versions, mediaReferences })
}

export function computeCanvasRevision(
  input: string | unknown,
  graphInput: BackupVersionGraph
): string {
  const canvas = normalizeDocumentScopeCanvas(input)
  const graph = parseVersionGraph(graphInput)
  return sha256Hex(`${stableStringify(canvas)}\n${stableStringify(graph)}`)
}

function validateGraphTopology(
  nodes: Map<string, BackupVersionNode>,
  references: readonly BackupMediaReference[]
) {
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (id: string) => {
    if (visiting.has(id)) {
      throw new BackupContractError("graph-cycle", "Version graph contains a cycle")
    }
    if (visited.has(id)) return
    const node = nodes.get(id)
    if (!node) {
      throw new BackupContractError("graph-invalid", "Version graph reference is missing")
    }
    visiting.add(id)
    if (node.parentVersionId) visit(node.parentVersionId)
    visiting.delete(id)
    visited.add(id)
  }
  for (const id of nodes.keys()) visit(id)

  const reachable = new Set<string>()
  const mark = (id: string) => {
    if (reachable.has(id)) return
    const node = nodes.get(id)
    if (!node) {
      throw new BackupContractError("graph-invalid", "Version graph reference is missing")
    }
    reachable.add(id)
    if (node.parentVersionId) mark(node.parentVersionId)
  }
  for (const reference of references) {
    if (!nodes.has(reference.versionId)) {
      throw new BackupContractError("graph-invalid", "Version graph reference is missing")
    }
    mark(reference.versionId)
  }
  for (const [id, node] of nodes) {
    if (node.origin !== "missing-parent" && !reachable.has(id)) {
      throw new BackupContractError("graph-orphan", "Version graph contains an orphan")
    }
  }
}

function canonicalizeGraph(graph: BackupVersionGraph): BackupVersionGraph {
  return cloneJson({
    schemaVersion: BACKUP_SCHEMA_VERSION,
    versions: [...graph.versions].sort((left, right) =>
      compareOrdinal(left.versionId, right.versionId)
    ),
    mediaReferences: [...graph.mediaReferences].sort((left, right) =>
      compareOrdinal(left.recordId, right.recordId)
    ),
  }) as BackupVersionGraph
}

function parseVersionNode(input: unknown): BackupVersionNode {
  if (!isPlainObject(input)) graphInvalid()
  const allowed = new Set([
    "versionId",
    "parentVersionId",
    "prompt",
    "feedback",
    "src",
    "width",
    "height",
    "createdAt",
    "kind",
    "origin",
  ])
  if (Object.keys(input).some((key) => !allowed.has(key))) graphInvalid()
  const kind = input.kind
  const origin = input.origin
  if (kind !== "image" && kind !== "video") graphInvalid()
  if (!new Set(["runtime", "record", "imported", "legacy", "missing-parent"]).has(String(origin))) {
    graphInvalid()
  }
  const node: BackupVersionNode = {
    versionId: requireString(input.versionId, "graph-invalid"),
    kind,
    origin: origin as BackupVersionNode["origin"],
  }
  copyOptionalString(input, node, "parentVersionId")
  copyOptionalStringValue(input, node, "prompt")
  copyOptionalStringValue(input, node, "feedback")
  copyOptionalString(input, node, "src")
  copyOptionalPositiveNumber(input, node, "width")
  copyOptionalPositiveNumber(input, node, "height")
  if (input.createdAt !== undefined) node.createdAt = requireIsoDate(input.createdAt)
  if (node.origin === "missing-parent" && Object.keys(node).some((key) => !["versionId", "kind", "origin"].includes(key))) {
    graphInvalid()
  }
  return node
}

function parseMediaReference(input: unknown): BackupMediaReference {
  if (!isPlainObject(input)) graphInvalid()
  const allowed = new Set(["recordId", "assetId", "versionId", "kind", "src"])
  if (Object.keys(input).some((key) => !allowed.has(key))) graphInvalid()
  if (input.kind !== "image" && input.kind !== "video") graphInvalid()
  return {
    recordId: requireString(input.recordId, "graph-invalid"),
    assetId: requireString(input.assetId, "graph-invalid"),
    versionId: requireString(input.versionId, "graph-invalid"),
    kind: input.kind,
    src: requireString(input.src, "graph-invalid"),
  }
}

function normalizeEmbeddedMetadata(document: CanvasRecord) {
  if (!isPlainObject(document.meta)) {
    document.meta = {}
    return
  }
  if (document.meta[VERSION_METADATA_KEY] === undefined) return
  document.meta[VERSION_METADATA_KEY] = parseMetadataPayload(
    document.meta[VERSION_METADATA_KEY]
  )
}

function parseMetadataPayload(input: unknown) {
  if (
    !isPlainObject(input) ||
    input.schemaVersion !== VERSION_METADATA_SCHEMA_VERSION ||
    !Array.isArray(input.versions) ||
    Object.keys(input).some((key) => !["schemaVersion", "versions"].includes(key))
  ) {
    throw new BackupContractError("graph-invalid", "Runtime version metadata is invalid")
  }
  return {
    schemaVersion: VERSION_METADATA_SCHEMA_VERSION,
    versions: canonicalizeRuntimeVersions(input.versions as RuntimeImageVersion[]),
  }
}

function parseCanvasInput(input: string | unknown) {
  let parsed: unknown = input
  if (typeof input === "string") {
    try {
      parsed = JSON.parse(input)
    } catch {
      throw new BackupContractError("invalid-canvas", "Canvas JSON is invalid")
    }
  }
  if (!isPlainObject(parsed)) {
    throw new BackupContractError("invalid-canvas", "Canvas document is invalid")
  }
  if (
    typeof parsed.tldrawFileFormatVersion !== "number" ||
    !Number.isFinite(parsed.tldrawFileFormatVersion) ||
    !Array.isArray(parsed.records) ||
    parsed.schema === undefined
  ) {
    throw new BackupContractError("invalid-canvas", "Canvas document is invalid")
  }
  return parsed as {
    tldrawFileFormatVersion: number
    schema: unknown
    records: unknown[]
  }
}

function cloneJson<T>(value: T): T {
  return JSON.parse(stableStringify(value)) as T
}

function stringOrUndefined(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function requireString(value: unknown, code: string) {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) {
    throw new BackupContractError(code, "Version graph contains an invalid identifier")
  }
  return value
}

function requireStringValue(value: unknown, code: string) {
  if (typeof value !== "string") {
    throw new BackupContractError(code, "Version graph contains invalid text metadata")
  }
  return value
}

function requirePositiveNumber(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) graphInvalid()
  return value
}

function positiveNumberOrUndefined(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
}

function requireIsoDate(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    throw new BackupContractError("graph-invalid", "Version graph contains an invalid timestamp")
  }
  return value
}

function copyOptionalString(
  input: Record<string, unknown>,
  output: Record<string, unknown>,
  key: string
) {
  if (input[key] !== undefined) output[key] = requireString(input[key], "graph-invalid")
}

function copyOptionalStringValue(
  input: Record<string, unknown>,
  output: Record<string, unknown>,
  key: string
) {
  if (input[key] !== undefined) output[key] = requireStringValue(input[key], "graph-invalid")
}

function copyOptionalPositiveNumber(
  input: Record<string, unknown>,
  output: Record<string, unknown>,
  key: string
) {
  if (input[key] !== undefined) output[key] = requirePositiveNumber(input[key])
}

function graphInvalid(): never {
  throw new BackupContractError("graph-invalid", "Version graph is invalid")
}

function compareOrdinal(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0
}
