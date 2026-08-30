import { constants as fsConstants } from "node:fs"
import {
  access,
  lstat,
  mkdir,
  open,
  realpath,
  stat,
} from "node:fs/promises"
import { homedir } from "node:os"
import {
  dirname,
  isAbsolute,
  join,
  parse,
  relative,
  resolve,
} from "node:path"

export type UserDataArea =
  | "asset"
  | "current"
  | "backup"
  | "journal"
  | "staging"
  | "usage"

export type UserDataRootOptions = {
  dataRoot?: string
  env?: Record<string, string | undefined>
  homeDirectory?: string
  platform?: NodeJS.Platform
  repositoryRoot?: string
}

export class UserDataRootError extends Error {
  constructor(
    readonly code:
      | "forbidden-user-data-root"
      | "invalid-user-data-root"
      | "unsafe-reparse-point"
      | "user-data-containment-failed",
    message: string
  ) {
    super(message)
    this.name = "UserDataRootError"
  }
}

const AREA_PARTS: Record<UserDataArea, readonly string[]> = {
  asset: ["data", "canvas-assets"],
  current: ["data", "current"],
  backup: ["backups"],
  journal: ["data", "journals"],
  staging: ["data", "staging"],
  usage: ["data", "usage"],
}

function normalizedPath(path: string) {
  const resolved = resolve(path)
  return process.platform === "win32" ? resolved.toLowerCase() : resolved
}

function isEqualOrInside(candidate: string, parent: string) {
  const relation = relative(normalizedPath(parent), normalizedPath(candidate))
  return relation === "" || (!relation.startsWith("..") && !isAbsolute(relation))
}

function forbiddenRepositoryRoots(repositoryRoot: string) {
  return [
    repositoryRoot,
    join(repositoryRoot, "public"),
    join(repositoryRoot, ".next"),
    join(repositoryRoot, "node_modules"),
    join(repositoryRoot, ".lhy-canvas"),
    join(repositoryRoot, ".omo", "backups"),
  ]
}

function validateConfiguredRoot(dataRoot: string, repositoryRoot: string) {
  if (!dataRoot.trim() || !isAbsolute(dataRoot)) {
    throw new UserDataRootError(
      "invalid-user-data-root",
      "LHY Canvas 用户数据目录必须是绝对路径"
    )
  }
  for (const forbiddenRoot of forbiddenRepositoryRoots(repositoryRoot)) {
    if (isEqualOrInside(dataRoot, forbiddenRoot)) {
      throw new UserDataRootError(
        "forbidden-user-data-root",
        "LHY Canvas 用户数据目录不能位于程序目录、public、.next、node_modules 或备份目录中"
      )
    }
  }
}

export function resolveUserDataRoot(options: UserDataRootOptions = {}) {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const homeDirectory = options.homeDirectory ?? homedir()
  const repositoryRoot = resolve(options.repositoryRoot ?? process.cwd())
  const configured = options.dataRoot ?? env.LHY_CANVAS_DATA_DIR
  let dataRoot: string

  if (configured?.trim()) {
    dataRoot = resolve(configured.trim())
  } else if (platform === "win32") {
    const localAppData = env.LOCALAPPDATA?.trim()
    dataRoot = localAppData
      ? join(localAppData, "LHY Canvas")
      : join(homeDirectory, "AppData", "Local", "LHY Canvas")
  } else if (platform === "darwin") {
    dataRoot = join(homeDirectory, "Library", "Application Support", "LHY Canvas")
  } else {
    const xdgDataHome = env.XDG_DATA_HOME?.trim()
    dataRoot = join(xdgDataHome || join(homeDirectory, ".local", "share"), "LHY Canvas")
  }

  validateConfiguredRoot(dataRoot, repositoryRoot)
  return dataRoot
}

export function getUserDataAreaPath(
  area: UserDataArea,
  options: UserDataRootOptions = {}
) {
  return join(resolveUserDataRoot(options), ...AREA_PARTS[area])
}

async function existingAncestor(path: string) {
  let current = resolve(path)
  while (true) {
    try {
      await lstat(current)
      return current
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
      const parent = dirname(current)
      if (parent === current) throw error
      current = parent
    }
  }
}

async function assertNoReparseComponents(path: string) {
  const target = resolve(path)
  const parsed = parse(target)
  let current = parsed.root
  const tail = target.slice(parsed.root.length).split(/[\\/]+/).filter(Boolean)

  for (const part of tail) {
    current = join(current, part)
    let entry
    try {
      entry = await lstat(current)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") break
      throw error
    }
    if (entry.isSymbolicLink()) {
      throw new UserDataRootError(
        "unsafe-reparse-point",
        "用户数据目录不能经过符号链接、目录联接或重解析点"
      )
    }
    const resolvedComponent = await realpath(current)
    if (normalizedPath(resolvedComponent) !== normalizedPath(current)) {
      throw new UserDataRootError(
        "unsafe-reparse-point",
        "用户数据目录不能经过符号链接、目录联接或重解析点"
      )
    }
  }
}

async function assertContainedByRealPath(path: string, root: string) {
  const rootAncestor = await existingAncestor(root)
  const pathAncestor = await existingAncestor(path)
  const [rootReal, pathReal] = await Promise.all([
    realpath(rootAncestor),
    realpath(pathAncestor),
  ])
  if (!isEqualOrInside(pathReal, rootReal)) {
    throw new UserDataRootError(
      "user-data-containment-failed",
      "用户数据目录的真实路径超出允许范围"
    )
  }
}

export async function ensureUserDataArea(
  area: UserDataArea,
  options: UserDataRootOptions = {}
) {
  const areaPath = await inspectUserDataArea(area, options)
  const root = resolveUserDataRoot(options)
  await mkdir(areaPath, { recursive: true })
  await assertNoReparseComponents(areaPath)
  await assertContainedByRealPath(areaPath, root)
  const areaStat = await stat(areaPath)
  if (!areaStat.isDirectory()) {
    throw new UserDataRootError(
      "user-data-containment-failed",
      "用户数据存储位置不是目录"
    )
  }
  return areaPath
}

export async function inspectUserDataArea(
  area: UserDataArea,
  options: UserDataRootOptions = {}
) {
  const root = resolveUserDataRoot(options)
  const areaPath = join(root, ...AREA_PARTS[area])
  await assertNoReparseComponents(root)
  await assertNoReparseComponents(areaPath)
  await assertContainedByRealPath(areaPath, root)
  return areaPath
}

export async function fsyncDirectory(directory: string) {
  try {
    const handle = await open(directory, fsConstants.O_RDONLY)
    try {
      await handle.sync()
    } finally {
      await handle.close()
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (process.platform === "win32" && ["EACCES", "EINVAL", "EPERM"].includes(code ?? "")) {
      return
    }
    throw error
  }
}

export async function assertSafeUserDataPath(
  path: string,
  options: UserDataRootOptions = {}
) {
  const root = resolveUserDataRoot(options)
  if (!isEqualOrInside(path, root)) {
    throw new UserDataRootError(
      "user-data-containment-failed",
      "用户数据路径超出允许范围"
    )
  }
  await assertNoReparseComponents(path)
  await assertContainedByRealPath(path, root)
  await access(root, fsConstants.F_OK)
}
