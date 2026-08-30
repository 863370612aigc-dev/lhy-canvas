import { readFile, readdir } from "node:fs/promises"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

const API_ROOT = join(process.cwd(), "src/app/api")
const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const

/**
 * Write routes the Codex toolchain calls from outside the browser.
 *
 * A same-origin guard rejects anything without a matching Origin, which is
 * exactly what a Node script sends — adding one here would break the bridge,
 * not harden it. Verified callers:
 *
 * - `codex-tasks` PATCH: scripts/codex-task-complete.mjs, codex-image-runner.mjs
 * - `codex-tasks/receive` POST: scripts/codex-task-listener.mjs, codex-image-runner.mjs
 *
 * Anything added here needs the caller named, so the next reader can check
 * whether the exemption is still earned.
 */
const EXTERNAL_CALLER_EXEMPTIONS: ReadonlyMap<string, readonly string[]> = new Map([
  ["codex-tasks/route.ts", ["POST", "PATCH"]],
  ["codex-tasks/receive/route.ts", ["POST"]],
])

const SAME_ORIGIN_GUARDS = ["validateJsonSameOriginWrite", "validateSameOriginWrite"]

async function findRouteFiles(directory: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const found: string[] = []
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      found.push(...(await findRouteFiles(join(directory, entry.name), relative)))
    } else if (entry.name === "route.ts") {
      found.push(relative)
    }
  }
  return found.sort()
}

function writeMethodsIn(source: string): string[] {
  return WRITE_METHODS.filter((method) =>
    new RegExp(`export\\s+async\\s+function\\s+${method}\\b`).test(source)
  )
}

describe("write route protection", () => {
  it("guards every write route against a cross-origin caller", async () => {
    // The app answers on localhost, so any page the user visits while it runs
    // can post to it. A request with a body but no JSON content type is a
    // "simple request": the browser sends it without a preflight, so nothing
    // stops it unless the route itself checks.
    const routes = await findRouteFiles(API_ROOT)
    expect(routes.length).toBeGreaterThan(20)

    const unguarded: string[] = []

    for (const route of routes) {
      const source = await readFile(join(API_ROOT, route), "utf8")
      const methods = writeMethodsIn(source)
      if (methods.length === 0) continue

      const exempt = EXTERNAL_CALLER_EXEMPTIONS.get(route) ?? []
      const needsGuard = methods.filter((method) => !exempt.includes(method))
      if (needsGuard.length === 0) continue

      const hasGuard = SAME_ORIGIN_GUARDS.some((guard) => source.includes(guard))
      if (!hasGuard) unguarded.push(`${route} (${needsGuard.join(", ")})`)
    }

    expect(unguarded).toEqual([])
  })

  it("keeps every exemption pointing at a route that still exists", async () => {
    // An exemption left behind after a route is renamed silently stops
    // covering anything, and silently stops being reviewed.
    const routes = new Set(await findRouteFiles(API_ROOT))
    for (const route of EXTERNAL_CALLER_EXEMPTIONS.keys()) {
      expect(routes.has(route)).toBe(true)
    }
  })

  it("exempts only methods the route actually declares", async () => {
    for (const [route, methods] of EXTERNAL_CALLER_EXEMPTIONS) {
      const source = await readFile(join(API_ROOT, route), "utf8")
      const declared = writeMethodsIn(source)
      for (const method of methods) {
        expect(declared).toContain(method)
      }
    }
  })

  it("keeps the exemption list short enough to review by hand", () => {
    // This is a list of holes. It should be read, not scrolled.
    expect(EXTERNAL_CALLER_EXEMPTIONS.size).toBeLessThanOrEqual(3)
  })
})
