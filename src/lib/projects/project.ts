export const LEGACY_PROJECT_ID = "legacy"
export const LEGACY_PERSISTENCE_KEY = "asui-ai-image-canvas-v1"
export const DEFAULT_PROJECT_NAME = "未命名项目"
export const LEGACY_PROJECT_NAME = "原有画布"

export type ProjectThumbnail = {
  kind: "asset"
  ref: string
}

export type ProjectRecord = {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  persistenceKey: string
  thumbnail?: ProjectThumbnail
  legacy?: boolean
}

const PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/

export function isValidProjectId(id: unknown): id is string {
  return typeof id === "string" && PROJECT_ID_PATTERN.test(id)
}

export function assertValidProjectId(id: string): string {
  if (!isValidProjectId(id)) throw new Error("项目 id 不正确")
  return id
}

export function projectPersistenceKey(id: string): string {
  assertValidProjectId(id)
  return id === LEGACY_PROJECT_ID
    ? LEGACY_PERSISTENCE_KEY
    : `asui-ai-image-canvas-v2:${id}`
}
