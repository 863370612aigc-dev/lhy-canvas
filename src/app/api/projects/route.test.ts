import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"

import { afterEach, describe, expect, it } from "vitest"

import { GET, POST } from "./route"

const roots: string[] = []

afterEach(async () => {
  delete process.env.LHY_CANVAS_DATA_DIR
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe("projects route", () => {
  it("lists legacy on an empty data root", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-projects-route-"))
    roots.push(dataRoot)
    process.env.LHY_CANVAS_DATA_DIR = dataRoot

    const response = await GET()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      expect.objectContaining({ id: "legacy", persistenceKey: "asui-ai-image-canvas-v1" }),
    ])
  })

  it("creates a project and rejects malformed names", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-projects-route-"))
    roots.push(dataRoot)
    process.env.LHY_CANVAS_DATA_DIR = dataRoot

    const created = await POST(new Request("http://localhost/api/projects", {
      method: "POST",
      body: JSON.stringify({ name: "我的项目" }),
      headers: { "content-type": "application/json" },
    }))
    const invalid = await POST(new Request("http://localhost/api/projects", {
      method: "POST",
      body: JSON.stringify({ name: "   " }),
      headers: { "content-type": "application/json" },
    }))

    expect(created.status).toBe(201)
    expect((await created.json()).name).toBe("我的项目")
    expect(invalid.status).toBe(400)
  })
})
