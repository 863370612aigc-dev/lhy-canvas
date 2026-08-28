import { randomUUID } from "node:crypto"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { normalizeProjectName } from "@/lib/canvas/project-metadata"
import {
  assertSafeUserDataPath,
  fsyncDirectory,
  resolveUserDataRoot,
  type UserDataRootOptions,
} from "@/lib/canvas/user-data-root"
import {
  assertValidProjectId,
  DEFAULT_PROJECT_NAME,
  LEGACY_PROJECT_ID,
  LEGACY_PROJECT_NAME,
  type ProjectRecord,
  projectPersistenceKey,
} from "@/lib/projects/project"

export type ProjectRegistryOptions = UserDataRootOptions

function projectsDirectory(options: ProjectRegistryOptions = {}) {
  return join(resolveUserDataRoot(options), "data", "projects")
}

function indexPath(options: ProjectRegistryOptions = {}) {
  return join(projectsDirectory(options), "index.json")
}

function legacyProject(now = new Date().toISOString()): ProjectRecord {
  return {
    id: LEGACY_PROJECT_ID,
    name: LEGACY_PROJECT_NAME,
    createdAt: now,
    updatedAt: now,
    persistenceKey: projectPersistenceKey(LEGACY_PROJECT_ID),
    legacy: true,
  }
}

function parseIndex(value: unknown): ProjectRecord[] {
  if (!Array.isArray(value)) throw new Error("项目索引格式不正确")
  return value.map((item) => {
    if (!item || typeof item !== "object") throw new Error("项目索引格式不正确")
    const record = item as Record<string, unknown>
    if (
      typeof record.id !== "string" ||
      typeof record.name !== "string" ||
      typeof record.createdAt !== "string" ||
      typeof record.updatedAt !== "string" ||
      typeof record.persistenceKey !== "string"
    ) throw new Error("项目索引格式不正确")
    assertValidProjectId(record.id)
    if (record.persistenceKey !== projectPersistenceKey(record.id)) throw new Error("项目索引持久化键不正确")
    const result: ProjectRecord = {
      id: record.id,
      name: normalizeProjectName(record.name),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      persistenceKey: record.persistenceKey,
    }
    if (record.legacy === true) result.legacy = true
    if (
      record.thumbnail &&
      typeof record.thumbnail === "object" &&
      (record.thumbnail as Record<string, unknown>).kind === "asset" &&
      typeof (record.thumbnail as Record<string, unknown>).ref === "string"
    ) {
      result.thumbnail = {
        kind: "asset",
        ref: (record.thumbnail as Record<string, string>).ref,
      }
    }
    return result
  })
}

async function ensureProjectsDirectory(options: ProjectRegistryOptions) {
  const directory = projectsDirectory(options)
  await mkdir(directory, { recursive: true })
  await assertSafeUserDataPath(directory, options)
  return directory
}

async function readIndex(options: ProjectRegistryOptions): Promise<ProjectRecord[] | undefined> {
  try {
    return parseIndex(JSON.parse(await readFile(indexPath(options), "utf8")))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw error
  }
}

async function writeIndex(projects: ProjectRecord[], options: ProjectRegistryOptions) {
  const directory = await ensureProjectsDirectory(options)
  const target = join(directory, "index.json")
  const temporary = join(directory, `.index.${randomUUID()}.tmp`)
  await writeFile(temporary, `${JSON.stringify(projects, null, 2)}\n`, {
    encoding: "utf8",
    flag: "wx",
  })
  try {
    await rename(temporary, target)
    await fsyncDirectory(directory)
  } catch (error) {
    await import("node:fs/promises").then(({ rm }) => rm(temporary, { force: true })).catch(() => undefined)
    throw error
  }
}

export async function listProjects(options: ProjectRegistryOptions = {}): Promise<ProjectRecord[]> {
  const projects = await readIndex(options)
  if (projects) return projects
  const legacy = legacyProject()
  await writeIndex([legacy], options)
  return [legacy]
}

export async function getProject(id: string, options: ProjectRegistryOptions = {}): Promise<ProjectRecord | undefined> {
  assertValidProjectId(id)
  return (await listProjects(options)).find((project) => project.id === id)
}

export async function createProject(
  name = DEFAULT_PROJECT_NAME,
  options: ProjectRegistryOptions = {}
): Promise<ProjectRecord> {
  const projects = await listProjects(options)
  const now = new Date().toISOString()
  const id = randomUUID()
  const project: ProjectRecord = {
    id,
    name: normalizeProjectName(name),
    createdAt: now,
    updatedAt: now,
    persistenceKey: projectPersistenceKey(id),
  }
  await writeIndex([...projects, project], options)
  return project
}

export async function updateProject(
  id: string,
  name: string,
  options: ProjectRegistryOptions = {}
): Promise<ProjectRecord | undefined> {
  assertValidProjectId(id)
  const projects = await listProjects(options)
  const existing = projects.find((project) => project.id === id)
  if (!existing) return undefined
  const updated: ProjectRecord = {
    ...existing,
    name: normalizeProjectName(name),
    updatedAt: new Date().toISOString(),
  }
  await writeIndex(projects.map((project) => project.id === id ? updated : project), options)
  return updated
}

export async function touchProject(
  id: string,
  options: ProjectRegistryOptions = {}
): Promise<ProjectRecord | undefined> {
  assertValidProjectId(id)
  const projects = await listProjects(options)
  const existing = projects.find((project) => project.id === id)
  if (!existing) return undefined
  const touched: ProjectRecord = { ...existing, updatedAt: new Date().toISOString() }
  await writeIndex(projects.map((project) => project.id === id ? touched : project), options)
  return touched
}
