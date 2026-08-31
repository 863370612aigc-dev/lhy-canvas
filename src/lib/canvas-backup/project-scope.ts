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

export type CanvasProjectArea = Exclude<UserDataArea, "asset" | "usage">

/**
 * The areas a project owns a copy of.
 *
 * `asset` is shared because the same image can appear in several projects, and
 * `usage` is shared because spend is a property of the machine and its API
 * keys, not of a project — splitting it per project would mean no page could
 * answer "what did I spend today".
 */
const AREA_PARTS: Record<CanvasProjectArea, readonly string[]> = {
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
  area: CanvasProjectArea,
  options: CanvasProjectScopeOptions = {},
) {
  const projectId = validateCanvasProjectId(options.projectId)
  if (!projectId) return getUserDataAreaPath(area, options)
  return join(resolveUserDataRoot(options), "projects", projectId, ...AREA_PARTS[area])
}

export async function ensureCanvasBackupArea(
  area: CanvasProjectArea,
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
  area: CanvasProjectArea,
  options: CanvasProjectScopeOptions = {},
) {
  if (!validateCanvasProjectId(options.projectId)) return inspectUserDataArea(area, options)
  const target = canvasBackupAreaPath(area, options)
  await assertSafeUserDataPath(target, options)
  return target
}
