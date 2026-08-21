export const CANVAS_DATA_GRAPH_VERSION = 1

export type CanvasDataType =
  | "text"
  | "image"
  | "video"
  | "audio"
  | "storyboard"
  | "material"

export type CanvasDataNodeKind =
  | "text"
  | "image"
  | "video"
  | "audio"
  | "script"
  | "material"
  | "preview-3d"
  | "model-3d"
  | "unknown"

export type CanvasDataEdge = {
  id: string
  sourceNodeId: string
  sourcePortId: string
  targetPortId: string
  dataType: CanvasDataType
  sourceRevision: string
  createdAt: string
}

export type CanvasDataState = "fresh" | "stale" | "missing"

export type CanvasDataGraphNode = {
  id: string
  kind: CanvasDataNodeKind
  revision: string
  inputEdges: CanvasDataEdge[]
  dataState: CanvasDataState
  staleFromNodeIds?: string[]
  staleAt?: string
  hasOutput?: boolean
}

export type CanvasDataPort = {
  id: string
  label: string
  direction: "input" | "output"
  dataTypes: readonly CanvasDataType[]
  maxConnections: number
}

export type CanvasDataGraphErrorCode =
  | "missing-node"
  | "missing-port"
  | "self"
  | "incompatible"
  | "duplicate"
  | "target-full"
  | "cycle"

export class CanvasDataGraphError extends Error {
  constructor(
    readonly code: CanvasDataGraphErrorCode,
    message: string
  ) {
    super(message)
    this.name = "CanvasDataGraphError"
  }
}

const INPUT_PORTS: Record<CanvasDataNodeKind, readonly CanvasDataPort[]> = {
  text: [
    { id: "context", label: "内容参考", direction: "input", dataTypes: ["text", "image"], maxConnections: 8 },
  ],
  image: [
    { id: "prompt", label: "提示词", direction: "input", dataTypes: ["text"], maxConnections: 1 },
    { id: "references", label: "参考图", direction: "input", dataTypes: ["image"], maxConnections: 5 },
  ],
  video: [
    { id: "prompt", label: "提示词", direction: "input", dataTypes: ["text"], maxConnections: 1 },
    {
      id: "references",
      label: "参考素材",
      direction: "input",
      dataTypes: ["image", "video"],
      maxConnections: 5,
    },
  ],
  audio: [
    { id: "prompt", label: "音频文本", direction: "input", dataTypes: ["text"], maxConnections: 1 },
  ],
  script: [
    { id: "context", label: "创作要求", direction: "input", dataTypes: ["text", "image"], maxConnections: 8 },
  ],
  material: [
    { id: "references", label: "素材", direction: "input", dataTypes: ["image", "video", "audio"], maxConnections: 20 },
  ],
  "preview-3d": [
    { id: "references", label: "多视角图片", direction: "input", dataTypes: ["image"], maxConnections: 12 },
  ],
  "model-3d": [
    { id: "preview", label: "3D 预览", direction: "input", dataTypes: ["material"], maxConnections: 1 },
  ],
  unknown: [],
}

const OUTPUT_PORTS: Record<CanvasDataNodeKind, readonly CanvasDataPort[]> = {
  text: [{ id: "result", label: "文本", direction: "output", dataTypes: ["text"], maxConnections: Infinity }],
  image: [{ id: "result", label: "图片", direction: "output", dataTypes: ["image"], maxConnections: Infinity }],
  video: [{ id: "result", label: "视频", direction: "output", dataTypes: ["video"], maxConnections: Infinity }],
  audio: [{ id: "result", label: "音频", direction: "output", dataTypes: ["audio"], maxConnections: Infinity }],
  script: [
    { id: "storyboard", label: "分镜", direction: "output", dataTypes: ["storyboard"], maxConnections: Infinity },
    { id: "text", label: "脚本", direction: "output", dataTypes: ["text"], maxConnections: Infinity },
  ],
  material: [
    { id: "material", label: "素材", direction: "output", dataTypes: ["material", "image"], maxConnections: Infinity },
  ],
  "preview-3d": [
    { id: "preview", label: "3D 预览", direction: "output", dataTypes: ["material"], maxConnections: Infinity },
  ],
  "model-3d": [
    { id: "model", label: "3D 模型", direction: "output", dataTypes: ["material"], maxConnections: Infinity },
  ],
  unknown: [],
}

const DATA_TYPES = new Set<CanvasDataType>([
  "text",
  "image",
  "video",
  "audio",
  "storyboard",
  "material",
])

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function nonEmptyString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null
}

function parseCanvasDataEdge(value: unknown): CanvasDataEdge | null {
  const record = asRecord(value)
  if (!record) return null
  const id = nonEmptyString(record.id)
  const sourceNodeId = nonEmptyString(record.sourceNodeId)
  const sourcePortId = nonEmptyString(record.sourcePortId)
  const targetPortId = nonEmptyString(record.targetPortId)
  const sourceRevision = nonEmptyString(record.sourceRevision)
  const createdAt = nonEmptyString(record.createdAt)
  const dataType = nonEmptyString(record.dataType)
  if (
    !id ||
    !sourceNodeId ||
    !sourcePortId ||
    !targetPortId ||
    !sourceRevision ||
    !createdAt ||
    !dataType ||
    !DATA_TYPES.has(dataType as CanvasDataType)
  ) {
    return null
  }
  return {
    id,
    sourceNodeId,
    sourcePortId,
    targetPortId,
    dataType: dataType as CanvasDataType,
    sourceRevision,
    createdAt,
  }
}

export function getCanvasDataPorts(kind: CanvasDataNodeKind) {
  return {
    inputs: INPUT_PORTS[kind],
    outputs: OUTPUT_PORTS[kind],
  }
}

export function parseCanvasDataInputs(meta: Record<string, unknown>): CanvasDataEdge[] {
  if (!Array.isArray(meta.dataInputs)) return []
  const seen = new Set<string>()
  return meta.dataInputs.flatMap((value) => {
    const edge = parseCanvasDataEdge(value)
    if (!edge || seen.has(edge.id)) return []
    seen.add(edge.id)
    return [edge]
  })
}

export function readCanvasDataState(meta: Record<string, unknown>): CanvasDataState {
  if (meta.dataState === "missing") return "missing"
  return meta.dataState === "stale" ? "stale" : "fresh"
}

export function withCanvasDataGraphMeta(
  meta: Record<string, unknown>,
  node: Pick<CanvasDataGraphNode, "inputEdges" | "dataState" | "staleFromNodeIds" | "staleAt">
) {
  return {
    ...meta,
    dataGraphVersion: CANVAS_DATA_GRAPH_VERSION,
    dataInputs: node.inputEdges,
    dataState: node.dataState,
    staleFromNodeIds: node.staleFromNodeIds ?? [],
    staleAt: node.staleAt ?? null,
  }
}

export function removeCanvasDataInput(
  meta: Record<string, unknown>,
  edgeId: string
): Record<string, unknown> {
  return {
    ...meta,
    dataGraphVersion: CANVAS_DATA_GRAPH_VERSION,
    dataInputs: parseCanvasDataInputs(meta).filter((edge) => edge.id !== edgeId),
  }
}

function edgeId() {
  return globalThis.crypto?.randomUUID?.() ?? `data-edge-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function hasPath(nodes: CanvasDataGraphNode[], fromId: string, toId: string) {
  const adjacency = new Map<string, string[]>()
  for (const node of nodes) {
    for (const edge of node.inputEdges) {
      const targets = adjacency.get(edge.sourceNodeId) ?? []
      targets.push(node.id)
      adjacency.set(edge.sourceNodeId, targets)
    }
  }

  const pending = [fromId]
  const visited = new Set<string>()
  while (pending.length > 0) {
    const current = pending.shift()
    if (!current || visited.has(current)) continue
    if (current === toId) return true
    visited.add(current)
    pending.push(...(adjacency.get(current) ?? []))
  }
  return false
}

function findCompatiblePorts(
  source: CanvasDataGraphNode,
  target: CanvasDataGraphNode,
  preferredTargetPortId?: string
) {
  const outputs = getCanvasDataPorts(source.kind).outputs
  const inputs = getCanvasDataPorts(target.kind).inputs.filter(
    (port) => !preferredTargetPortId || port.id === preferredTargetPortId
  )
  for (const output of outputs) {
    for (const dataType of output.dataTypes) {
      const input = inputs.find((candidate) => candidate.dataTypes.includes(dataType))
      if (input) return { output, input, dataType }
    }
  }
  return null
}

export function connectCanvasDataNodes(options: {
  nodes: CanvasDataGraphNode[]
  sourceNodeId: string
  targetNodeId: string
  preferredTargetPortId?: string
  edgeId?: string
  now?: string
}) {
  const source = options.nodes.find((node) => node.id === options.sourceNodeId)
  const target = options.nodes.find((node) => node.id === options.targetNodeId)
  if (!source || !target) {
    throw new CanvasDataGraphError("missing-node", "找不到连线两端的节点")
  }
  if (source.id === target.id) {
    throw new CanvasDataGraphError("self", "节点不能连接到自己")
  }
  const ports = findCompatiblePorts(source, target, options.preferredTargetPortId)
  if (!ports) {
    throw new CanvasDataGraphError("incompatible", "这两个端口的数据类型不兼容")
  }
  if (
    target.inputEdges.some(
      (edge) => edge.sourceNodeId === source.id && edge.targetPortId === ports.input.id
    )
  ) {
    throw new CanvasDataGraphError("duplicate", "这两个节点已经连接")
  }
  const connectionCount = target.inputEdges.filter(
    (edge) => edge.targetPortId === ports.input.id
  ).length
  if (connectionCount >= ports.input.maxConnections) {
    throw new CanvasDataGraphError("target-full", `${ports.input.label}最多连接 ${ports.input.maxConnections} 个上游`)
  }
  if (hasPath(options.nodes, target.id, source.id)) {
    throw new CanvasDataGraphError("cycle", "这条连线会形成循环")
  }

  const edge: CanvasDataEdge = {
    id: options.edgeId ?? edgeId(),
    sourceNodeId: source.id,
    sourcePortId: ports.output.id,
    targetPortId: ports.input.id,
    dataType: ports.dataType,
    sourceRevision: source.revision,
    createdAt: options.now ?? new Date().toISOString(),
  }
  const nextTarget: CanvasDataGraphNode = {
    ...target,
    inputEdges: [...target.inputEdges, edge],
    dataState: target.hasOutput ? "stale" : target.dataState,
    staleFromNodeIds: target.hasOutput
      ? Array.from(new Set([...(target.staleFromNodeIds ?? []), source.id]))
      : target.staleFromNodeIds,
    staleAt: target.hasOutput ? edge.createdAt : target.staleAt,
  }
  return {
    edge,
    nodes: options.nodes.map((node) => (node.id === target.id ? nextTarget : node)),
  }
}

export function markCanvasDownstreamStale(
  nodes: CanvasDataGraphNode[],
  changedNodeIds: string[],
  options: { now?: string } = {}
) {
  const nodeIds = new Set(nodes.map((node) => node.id))
  const changed = new Set(changedNodeIds)
  if (changed.size === 0) return nodes
  const affectedReasons = new Map<string, Set<string>>()
  for (const id of changed) affectedReasons.set(id, new Set())

  let progressed = true
  while (progressed) {
    progressed = false
    for (const target of nodes) {
      for (const edge of target.inputEdges) {
        const sourceReasons = affectedReasons.get(edge.sourceNodeId)
        if (!sourceReasons || changed.has(target.id)) continue
        const targetReasons = affectedReasons.get(target.id) ?? new Set<string>()
        const previousSize = targetReasons.size
        targetReasons.add(edge.sourceNodeId)
        for (const reason of sourceReasons) targetReasons.add(reason)
        affectedReasons.set(target.id, targetReasons)
        if (targetReasons.size !== previousSize) progressed = true
      }
    }
  }

  const now = options.now ?? new Date().toISOString()
  return nodes.map((node) => {
    if (changed.has(node.id)) return node
    const reasons = affectedReasons.get(node.id)
    if (!reasons?.size) return node
    const missingSourceIds = node.inputEdges
      .filter((edge) => !nodeIds.has(edge.sourceNodeId))
      .map((edge) => edge.sourceNodeId)
    return {
      ...node,
      dataState: missingSourceIds.length > 0 ? ("missing" as const) : ("stale" as const),
      staleFromNodeIds: Array.from(new Set([...reasons, ...missingSourceIds])).sort(),
      staleAt: node.staleAt ?? now,
    }
  })
}

export function reconcileCanvasDataGraphState(
  nodes: readonly CanvasDataGraphNode[]
): CanvasDataGraphNode[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]))

  let nextNodes = nodes.map<CanvasDataGraphNode>((node) => {
    const missingSourceIds = node.inputEdges.flatMap((edge) =>
      nodeById.has(edge.sourceNodeId) ? [] : [edge.sourceNodeId]
    )
    if (missingSourceIds.length > 0) {
      return {
        ...node,
        dataState: "missing",
        staleFromNodeIds: Array.from(new Set([
          ...(node.staleFromNodeIds ?? []),
          ...missingSourceIds,
        ])).sort(),
      }
    }

    const staleSourceIds = node.inputEdges.flatMap((edge) => {
      const source = nodeById.get(edge.sourceNodeId)
      return source && source.revision !== edge.sourceRevision ? [source.id] : []
    })
    if (staleSourceIds.length > 0 || node.dataState === "stale") {
      return {
        ...node,
        dataState: "stale",
        staleFromNodeIds: Array.from(new Set([
          ...(node.staleFromNodeIds ?? []),
          ...staleSourceIds,
        ])).sort(),
      }
    }

    if (node.dataState !== "missing") return node
    return {
      ...node,
      dataState: "fresh",
      staleFromNodeIds: [],
      staleAt: undefined,
    }
  })

  for (let iteration = 0; iteration < nodes.length; iteration += 1) {
    const effectiveById = new Map(nextNodes.map((node) => [node.id, node]))
    let changed = false
    nextNodes = nextNodes.map((node) => {
      if (node.dataState === "missing") return node
      const staleUpstream = node.inputEdges.flatMap((edge) => {
        const source = effectiveById.get(edge.sourceNodeId)
        return source && source.dataState !== "fresh" ? [source] : []
      })
      if (staleUpstream.length === 0) return node

      const staleFromNodeIds = Array.from(new Set([
        ...(node.staleFromNodeIds ?? []),
        ...staleUpstream.flatMap((source) => [source.id, ...(source.staleFromNodeIds ?? [])]),
      ])).sort()
      if (
        node.dataState === "stale" &&
        JSON.stringify(node.staleFromNodeIds ?? []) === JSON.stringify(staleFromNodeIds)
      ) {
        return node
      }
      changed = true
      return {
        ...node,
        dataState: "stale" as const,
        staleFromNodeIds,
      }
    })
    if (!changed) break
  }

  return nextNodes
}

export function refreshCanvasDataNode(nodes: CanvasDataGraphNode[], nodeId: string) {
  const sourceById = new Map(nodes.map((node) => [node.id, node]))
  return nodes.map((node) => {
    if (node.id !== nodeId) return node
    const missingSource = node.inputEdges.some((edge) => !sourceById.has(edge.sourceNodeId))
    return {
      ...node,
      inputEdges: node.inputEdges.map((edge) => ({
        ...edge,
        sourceRevision: sourceById.get(edge.sourceNodeId)?.revision ?? edge.sourceRevision,
      })),
      dataState: missingSource ? ("missing" as const) : ("fresh" as const),
      staleFromNodeIds: missingSource
        ? node.inputEdges.filter((edge) => !sourceById.has(edge.sourceNodeId)).map((edge) => edge.sourceNodeId)
        : [],
      staleAt: missingSource ? node.staleAt : undefined,
    }
  })
}

export function resolveCanvasDataReferences(nodes: CanvasDataGraphNode[], targetNodeId: string) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const target = nodeById.get(targetNodeId)
  if (!target) return []
  return target.inputEdges.map((edge) => {
    const source = nodeById.get(edge.sourceNodeId)
    const status = !source
      ? "missing"
      : source.revision === edge.sourceRevision
        ? "current"
        : "stale"
    return { edge, source, status } as const
  })
}

export function computeCanvasDataNodeRevision(
  kind: CanvasDataNodeKind,
  meta: Record<string, unknown>
) {
  const values =
    kind === "image"
      ? [meta.latestVersionId, meta.latestImageShapeId]
      : kind === "video"
        ? [meta.latestVideoShapeId, meta.videoSrc]
        : kind === "text" || kind === "script"
          ? [meta.content, meta.agentPromptContent, meta.updatedAt]
          : [meta.outputId, meta.updatedAt]
  return `${kind}:${values.map((value) => (typeof value === "string" ? value : "")).join("|")}`
}
