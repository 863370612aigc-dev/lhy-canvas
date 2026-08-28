import { mkdtemp, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"

import { afterEach, describe, expect, it } from "vitest"

import {
  createProject,
  getProject,
  listProjects,
  updateProject,
  touchProject,
} from "./project-registry"

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe("project registry", () => {
  it("registers the legacy canvas without copying its persistence data", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-project-registry-"))
    roots.push(dataRoot)

    const projects = await listProjects({ dataRoot, repositoryRoot: process.cwd() })

    expect(projects).toEqual([
      expect.objectContaining({
        id: "legacy",
        name: "原有画布",
        legacy: true,
        persistenceKey: "asui-ai-image-canvas-v1",
      }),
    ])
    await expect(readFile(join(dataRoot, "data", "projects", "legacy", "canvas.tldr"))).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("creates independent v2 persistence keys and atomically persists lightweight records", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-project-registry-"))
    roots.push(dataRoot)
    const options = { dataRoot, repositoryRoot: process.cwd() }

    const first = await createProject("项目 A", options)
    const second = await createProject("项目 B", options)
    const index = JSON.parse(await readFile(join(dataRoot, "data", "projects", "index.json"), "utf8")) as unknown

    expect(first.persistenceKey).toMatch(/^asui-ai-image-canvas-v2:[0-9a-f-]{36}$/)
    expect(first.persistenceKey).not.toBe(second.persistenceKey)
    expect(index).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: first.id, name: "项目 A", persistenceKey: first.persistenceKey }),
      expect.objectContaining({ id: second.id, name: "项目 B", persistenceKey: second.persistenceKey }),
    ]))
    expect(JSON.stringify(index)).not.toContain("canvas.tldr")
    expect(JSON.stringify(index)).not.toContain("apiKey")
  })

  it("rejects traversal ids and updates only the project name", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-project-registry-"))
    roots.push(dataRoot)
    const options = { dataRoot, repositoryRoot: process.cwd() }
    const project = await createProject("旧名称", options)

    await expect(getProject("../outside", options)).rejects.toThrow(/项目 id|项目/) 
    const updated = await updateProject(project.id, "新名称", options)
    expect(updated).toMatchObject({ id: project.id, name: "新名称", persistenceKey: project.persistenceKey })
  })

  it("touches a project when it is opened without changing its name or key", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-project-registry-"))
    roots.push(dataRoot)
    const options = { dataRoot, repositoryRoot: process.cwd() }
    const project = await createProject("打开测试", options)
    const opened = await touchProject(project.id, options)

    expect(opened).toMatchObject({ id: project.id, name: project.name, persistenceKey: project.persistenceKey })
    expect(new Date(opened?.updatedAt ?? 0).getTime()).toBeGreaterThanOrEqual(new Date(project.updatedAt).getTime())
  })
})
