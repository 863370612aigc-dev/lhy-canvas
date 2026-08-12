import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { GET, HEAD } from "./route"

const fixtureName = "lhy-runtime-asset-test.svg"
const fixturePath = join(process.cwd(), "public", "canvas-assets", fixtureName)
const context = { params: Promise.resolve({ fileName: fixtureName }) }

afterEach(async () => {
  await rm(fixturePath, { force: true })
})

describe("GET /canvas-assets/[fileName]", () => {
  it("serves assets created after the production build", async () => {
    const source = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" />'
    await mkdir(join(process.cwd(), "public", "canvas-assets"), { recursive: true })
    await writeFile(fixturePath, source, "utf8")

    const response = await GET(new Request(`http://localhost/canvas-assets/${fixtureName}`), context)

    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8")
    expect(await response.text()).toBe(source)
  })

  it("returns headers without a body for HEAD requests", async () => {
    await mkdir(join(process.cwd(), "public", "canvas-assets"), { recursive: true })
    await writeFile(fixturePath, "asset", "utf8")

    const response = await HEAD(new Request(`http://localhost/canvas-assets/${fixtureName}`, { method: "HEAD" }), context)

    expect(response.status).toBe(200)
    expect(response.headers.get("content-length")).toBe("5")
    expect(await response.text()).toBe("")
  })

  it("rejects traversal-style file names", async () => {
    const response = await GET(
      new Request("http://localhost/canvas-assets/secret.txt"),
      { params: Promise.resolve({ fileName: "../secret.txt" }) }
    )

    expect(response.status).toBe(404)
  })
})
