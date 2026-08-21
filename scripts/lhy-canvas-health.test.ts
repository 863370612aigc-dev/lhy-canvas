import { describe, expect, it, vi } from "vitest"

import {
  checkLhyCanvasEndpoint,
  extractRequiredCanvasScripts,
} from "./lhy-canvas-health.mjs"

describe("LHY Canvas launcher health check", () => {
  it("extracts unique same-origin Next.js scripts only", () => {
    expect(
      extractRequiredCanvasScripts(
        [
          '<script src="/_next/static/chunks/webpack-a.js"></script>',
          '<script src="/_next/static/chunks/app/page-b.js"></script>',
          '<script src="/_next/static/chunks/app/page-b.js"></script>',
          '<script src="https://cdn.example.com/other.js"></script>',
        ].join(""),
        "http://localhost:3001/"
      )
    ).toEqual([
      "http://localhost:3001/_next/static/chunks/webpack-a.js",
      "http://localhost:3001/_next/static/chunks/app/page-b.js",
    ])
  })

  it("accepts a page only when its required scripts are loadable", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url === "http://localhost:3001/") {
        return new Response(
          'LHY Canvas<script src="/_next/static/chunks/webpack-a.js"></script>',
          { status: 200, headers: { "content-type": "text/html" } }
        )
      }
      return new Response("self.webpackChunk_N_E=[]", {
        status: 200,
        headers: { "content-type": "application/javascript" },
      })
    })

    await expect(
      checkLhyCanvasEndpoint({ url: "http://localhost:3001/", fetchImpl })
    ).resolves.toMatchObject({ healthy: true, scriptCount: 1 })
  })

  it("rejects the exact failure mode where HTML is 200 but a chunk is 500", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url === "http://localhost:3001/") {
        return new Response(
          'LHY Canvas<script src="/_next/static/chunks/app/page-stale.js"></script>',
          { status: 200 }
        )
      }
      return new Response("Internal Server Error", { status: 500 })
    })

    await expect(
      checkLhyCanvasEndpoint({ url: "http://localhost:3001/", fetchImpl })
    ).resolves.toMatchObject({
      healthy: false,
      reason: "script-http-500",
      failedScript: "http://localhost:3001/_next/static/chunks/app/page-stale.js",
    })
  })

  it("rejects an unrelated page and a shell without boot scripts", async () => {
    await expect(
      checkLhyCanvasEndpoint({
        url: "http://localhost:3001/",
        fetchImpl: async () => new Response("another app", { status: 200 }),
      })
    ).resolves.toMatchObject({ healthy: false, reason: "missing-app-marker" })

    await expect(
      checkLhyCanvasEndpoint({
        url: "http://localhost:3001/",
        fetchImpl: async () => new Response("LHY Canvas", { status: 200 }),
      })
    ).resolves.toMatchObject({ healthy: false, reason: "missing-boot-scripts" })
  })
})
