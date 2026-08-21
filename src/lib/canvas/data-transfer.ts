import type { CanvasDataState } from "./data-graph"

export type CanvasTextTransferInput = {
  readonly sourceNodeId: string
  readonly state: CanvasDataState
  readonly value?: string
}

export type CanvasPromptTransfer = {
  readonly prompt: string
  readonly state: CanvasDataState
  readonly sourceNodeIds: readonly string[]
}

function combineTransferState(
  states: readonly CanvasDataState[]
): CanvasDataState {
  if (states.some((state) => state === "missing")) return "missing"
  if (states.some((state) => state === "stale")) return "stale"
  return "fresh"
}

export function resolveCanvasPromptTransfer(
  localPrompt: string,
  inputs: readonly CanvasTextTransferInput[]
): CanvasPromptTransfer {
  const promptParts = inputs.flatMap((input) => {
    const value = input.value?.trim()
    return value ? [value] : []
  })
  const localValue = localPrompt.trim()
  if (localValue) promptParts.push(localValue)

  return {
    prompt: Array.from(new Set(promptParts)).join("\n\n"),
    state: combineTransferState(inputs.map((input) => input.state)),
    sourceNodeIds: Array.from(new Set(inputs.map((input) => input.sourceNodeId))),
  }
}

export type CanvasMediaKind = "image" | "video"

export type CanvasMediaTransferInput = {
  readonly sourceNodeId: string
  readonly state: CanvasDataState
  readonly mediaType: CanvasMediaKind
  readonly src?: string
}

export type CanvasMediaReference = {
  readonly sourceNodeId: string
  readonly mediaType: CanvasMediaKind
  readonly src: string
  readonly name: string
  readonly state: CanvasDataState
}

export type CanvasMediaTransfer = {
  readonly references: readonly CanvasMediaReference[]
  readonly state: CanvasDataState
  readonly sourceNodeIds: readonly string[]
  /** Upstream nodes that no longer exist. These break the link and block generation. */
  readonly missingSourceNodeIds: readonly string[]
  /** Upstream nodes that exist but hold no media yet. These warn without blocking. */
  readonly pendingSourceNodeIds: readonly string[]
}

const MEDIA_KIND_LABEL: Record<CanvasMediaKind, string> = {
  image: "上游图片",
  video: "上游视频",
}

/**
 * Resolve upstream media edges into generation references.
 *
 * Two failure modes are kept apart on purpose. A deleted upstream node is
 * `missing`: the link is broken, and the caller blocks generation. A node that
 * still exists but holds no media yet — freshly created, or created by a
 * workflow preset that connects before generating — is `pending`: the caller
 * warns but must not block, because connect-then-generate is the normal
 * authoring order. Collapsing the two would deadlock that flow.
 *
 * Stale sources still contribute their latest payload so a rerun uses current
 * data while the caller can still show the stale state.
 */
export function resolveCanvasMediaTransfer(
  inputs: readonly CanvasMediaTransferInput[]
): CanvasMediaTransfer {
  const references: CanvasMediaReference[] = []
  const missingSourceNodeIds: string[] = []
  const pendingSourceNodeIds: string[] = []
  const pendingStates: CanvasDataState[] = []
  const seenReferenceKeys = new Set<string>()
  const kindCounts: Record<CanvasMediaKind, number> = { image: 0, video: 0 }

  for (const input of inputs) {
    if (input.state === "missing") {
      if (!missingSourceNodeIds.includes(input.sourceNodeId)) {
        missingSourceNodeIds.push(input.sourceNodeId)
      }
      continue
    }

    const src = input.src?.trim()
    if (!src) {
      if (!pendingSourceNodeIds.includes(input.sourceNodeId)) {
        pendingSourceNodeIds.push(input.sourceNodeId)
        pendingStates.push(input.state)
      }
      continue
    }

    const referenceKey = `${input.sourceNodeId}::${src}`
    if (seenReferenceKeys.has(referenceKey)) continue
    seenReferenceKeys.add(referenceKey)

    kindCounts[input.mediaType] += 1
    references.push({
      sourceNodeId: input.sourceNodeId,
      mediaType: input.mediaType,
      src,
      name: `${MEDIA_KIND_LABEL[input.mediaType]} ${kindCounts[input.mediaType]}`,
      state: input.state,
    })
  }

  const effectiveStates: CanvasDataState[] = [
    ...references.map((reference) => reference.state),
    ...pendingStates,
    ...missingSourceNodeIds.map(() => "missing" as const),
  ]

  return {
    references,
    state: combineTransferState(effectiveStates),
    sourceNodeIds: Array.from(new Set(inputs.map((input) => input.sourceNodeId))),
    missingSourceNodeIds,
    pendingSourceNodeIds,
  }
}
