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

function combineTransferState(inputs: readonly CanvasTextTransferInput[]): CanvasDataState {
  if (inputs.some((input) => input.state === "missing")) return "missing"
  if (inputs.some((input) => input.state === "stale")) return "stale"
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
    state: combineTransferState(inputs),
    sourceNodeIds: Array.from(new Set(inputs.map((input) => input.sourceNodeId))),
  }
}
