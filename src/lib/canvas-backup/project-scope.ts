import { mkdir } from "node:fs/promises"
import { join } from "node:path"

import {
  assertSafeUserDataPath,
  ensureUserDataArea,
  getUserDataAreaPath,
  inspectUserDataArea,
  resolveUserDataRoot,
  type UserDataArea,
  type UserDataRootOptions,
} from "../canvas/user-data-root"

export const LEGACY_CANVAS_PROJECT_ID = "legacy"

export type CanvasProjectScopeOptions = UserDataRootOptions & {
  readonly projectId?: string
}

const AREA_PARTS: Record<Exclude<UserDataArea, "asset">, readonly string[]> = {
  current: ["data", "current"],
  backup: ["backups"],
  journal: ["data", "journals"],
  staging: ["data", "staging"],
}

export function validateCanvasProjectId(projectId?: string) {
  if (!projectId || projectId === LEGACY_CANVAS_PROJECT_ID) return undefined
  if (!/^[a-z0-9][a-z0-9_-]{0,127}$/.test(projectId)) {
    throw new Error("项目标识无效")
  }
  return projectId
}

export function canvasBackupAreaPath(
  area: Exclude<UserDataArea, "asset">,
  options: CanvasProjectScopeOptions = {},
) {
  const projectId = validateCanvasProjectId(options.projectId)
  if (!projectId) return getUserDataAreaPath(area, options)
  return join(resolveUserDataRoot(options), "projects", projectId, ...AREA_PARTS[area])
}

export async function ensureCanvasBackupArea(
  area: Exclude<UserDataArea, "asset">,
  options: CanvasProjectScopeOptions = {},
) {
  if (!validateCanvasProjectId(options.projectId)) return ensureUserDataArea(area, options)
  const root = resolveUserDataRoot(options)
  const target = canvasBackupAreaPath(area, options)
  await mkdir(root, { recursive: true })
  await assertSafeUserDataPath(root, options)
  await mkdir(target, { recursive: true })
  await assertSafeUserDataPath(target, options)
  return target
}

export async function inspectCanvasBackupArea(
  area: Exclude<UserDataArea, "asset">,
  options: CanvasProjectScopeOptions = {},
) {
  if (!validateCanvasProjectId(options.projectId)) return inspectUserDataArea(area, options)
  const target = canvasBackupAreaPath(area, options)
  await assertSafeUserDataPath(target, options)
  return target
}
