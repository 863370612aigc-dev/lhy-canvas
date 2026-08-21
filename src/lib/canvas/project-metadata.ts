export const DEFAULT_PROJECT_NAME = "未命名项目"

export function normalizeProjectName(value: string): string {
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : DEFAULT_PROJECT_NAME
}

export function projectNameFromMeta(meta: unknown): string {
  if (!meta || typeof meta !== "object" || !("projectName" in meta)) return DEFAULT_PROJECT_NAME
  return normalizeProjectName(typeof meta.projectName === "string" ? meta.projectName : "")
}

export function withProjectName(meta: Record<string, unknown>, value: string): Record<string, unknown> {
  return { ...meta, projectName: normalizeProjectName(value) }
}
