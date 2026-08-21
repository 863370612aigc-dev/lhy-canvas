export function resolveNodeModelId(meta: Record<string, unknown>, fallbackModel: string) {
  const modelId = typeof meta.modelId === "string" ? meta.modelId.trim() : ""
  return modelId || fallbackModel.trim()
}

export function withNodeModelId(meta: Record<string, unknown>, modelId: string) {
  return {
    ...meta,
    modelId: modelId.trim(),
  }
}

export function buildNodeModelChoices({
  catalogModels,
  currentModel,
  fallbackModel,
}: {
  catalogModels: readonly string[]
  currentModel: string
  fallbackModel: string
}) {
  return [...new Set([currentModel.trim(), fallbackModel.trim(), ...catalogModels.map((model) => model.trim())])]
    .filter(Boolean)
    .sort((a, b) => {
      if (a === currentModel.trim()) return -1
      if (b === currentModel.trim()) return 1
      return a.localeCompare(b)
    })
}
