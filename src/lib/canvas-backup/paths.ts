import { lstat, mkdir, realpath } from "node:fs/promises"
import { dirname, isAbsolute, parse, relative, resolve, sep } from "node:path"

import { BackupContractError } from "./schema"

const WINDOWS_RESERVED_NAME =
  /^(?:CON|PRN|AUX|NUL|CLOCK\$|COM(?:[1-9]|[\u00B9\u00B2\u00B3])|LPT(?:[1-9]|[\u00B9\u00B2\u00B3]))(?:\..*)?$/i
const WINDOWS_INVALID_CHARACTER = /[\u0000-\u001f\u007f:<>"|?*]/

export function validateArchiveEntryPath(input: string): string {
  if (typeof input !== "string" || input.length === 0) return invalidPath()
  if (input.length > 1024 || input.normalize("NFC") !== input) return invalidPath()
  if (input.includes("\\") || input.startsWith("/") || input.startsWith("//")) {
    return invalidPath()
  }
  if (/^[A-Za-z]:/.test(input) || isAbsolute(input)) return invalidPath()
  if (WINDOWS_INVALID_CHARACTER.test(input)) return invalidPath()

  const segments = input.split("/")
  if (segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) {
    return invalidPath()
  }
  for (const segment of segments) {
    if (segment.length > 255) return invalidPath()
    if (segment.endsWith(".") || segment.endsWith(" ")) return invalidPath()
    if (WINDOWS_RESERVED_NAME.test(segment)) return invalidPath()
  }
  return input
}

export function validateCanvasAssetUrl(input: string): string {
  const prefix = "/canvas-assets/"
  if (typeof input !== "string" || !input.startsWith(prefix)) {
    throw new BackupContractError("unsupported-asset-source", "Asset source is not supported")
  }
  const encodedName = input.slice(prefix.length)
  if (!encodedName || encodedName.includes("/") || encodedName.includes("?") || encodedName.includes("#")) {
    throw new BackupContractError("invalid-asset-url", "Canvas asset URL is invalid")
  }

  let decodedName: string
  try {
    decodedName = decodeURIComponent(encodedName)
  } catch {
    throw new BackupContractError("invalid-asset-url", "Canvas asset URL is invalid")
  }
  if (decodedName.includes("/")) {
    throw new BackupContractError("invalid-asset-url", "Canvas asset URL is invalid")
  }
  try {
    validateArchiveEntryPath(decodedName)
  } catch {
    throw new BackupContractError("invalid-asset-url", "Canvas asset URL is invalid")
  }
  return decodedName
}

export async function assertNoReparseComponents(target: string, root: string): Promise<void> {
  const absoluteRoot = resolve(root)
  const absoluteTarget = resolve(target)
  assertPathContained(absoluteRoot, absoluteTarget)
  await assertExistingPathHasNoReparse(absoluteRoot)
  await assertExistingPathHasNoReparse(absoluteTarget)

  let existing = absoluteTarget
  while (!(await pathExists(existing))) {
    const parent = dirname(existing)
    if (parent === existing) {
      throw new BackupContractError("staging-containment", "Staging path is not contained")
    }
    existing = parent
  }

  const [realRoot, realExisting] = await Promise.all([realpath(absoluteRoot), realpath(existing)])
  assertPathContained(realRoot, realExisting)
}

export async function createFreshStagingRoot(parent: string, childName: string): Promise<string> {
  if (childName.includes("/")) invalidPath()
  validateArchiveEntryPath(childName)
  const absoluteParent = resolve(parent)
  const staging = resolve(absoluteParent, childName)
  assertPathContained(absoluteParent, staging)
  await assertNoReparseComponents(absoluteParent, absoluteParent)
  try {
    await mkdir(staging, { recursive: false })
  } catch (error) {
    if (isNodeError(error) && error.code === "EEXIST") {
      throw new BackupContractError("staging-exists", "Staging directory already exists", 409)
    }
    throw new BackupContractError("staging-create-failed", "Staging directory could not be created")
  }
  await assertNoReparseComponents(staging, absoluteParent)
  return staging
}

export function assertPathContained(root: string, candidate: string): void {
  const fromRoot = relative(resolve(root), resolve(candidate))
  if (fromRoot === "") return
  if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
    throw new BackupContractError("staging-containment", "Staging path is not contained")
  }
}

async function assertExistingPathHasNoReparse(input: string): Promise<void> {
  const absolute = resolve(input)
  const root = parse(absolute).root
  const tail = absolute.slice(root.length).split(sep).filter(Boolean)
  let current = root

  for (const segment of tail) {
    current = resolve(current, segment)
    let stats
    try {
      stats = await lstat(current)
    } catch (error) {
      if (isNodeError(error) && error.code === "ENOENT") return
      throw new BackupContractError("reparse-check-failed", "Staging path could not be checked")
    }
    if (stats.isSymbolicLink()) {
      throw new BackupContractError("reparse-path", "Staging path crosses a reparse point")
    }
    const resolvedCurrent = await realpath(current)
    if (normalizeFsPath(resolvedCurrent) !== normalizeFsPath(current)) {
      throw new BackupContractError("reparse-path", "Staging path crosses a reparse point")
    }
  }
}

async function pathExists(input: string) {
  try {
    await lstat(input)
    return true
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") return false
    throw new BackupContractError("reparse-check-failed", "Staging path could not be checked")
  }
}

function normalizeFsPath(input: string) {
  return process.platform === "win32" ? resolve(input).toLowerCase() : resolve(input)
}

function invalidPath(): never {
  throw new BackupContractError("invalid-path", "Archive path is unsafe")
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error
}
