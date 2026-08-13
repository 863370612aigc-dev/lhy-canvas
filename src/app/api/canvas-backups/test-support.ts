import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { expect } from "vitest"

import { buildCanvasBackup } from "@/lib/canvas-backup/archive"
import { publishCurrentCanvas } from "@/lib/canvas-backup/current-state"
import {
  MP4_BYTES,
  makeCanvas,
  makeVersions,
  pngDataUrl,
} from "@/lib/canvas-backup/test-fixtures"

const MP4_DATA_URL = `data:video/mp4;base64,${Buffer.from(MP4_BYTES).toString("base64")}`

export type RouteFixture = Awaited<ReturnType<typeof useRouteDataRoot>>

export async function useRouteDataRoot(prefix: string) {
  const parent = await mkdtemp(join(tmpdir(), prefix))
  const dataRoot = join(parent, "data-root")
  await mkdir(dataRoot, { recursive: true })
  const originalDataRoot = process.env.LHY_CANVAS_DATA_DIR
  process.env.LHY_CANVAS_DATA_DIR = dataRoot
  return {
    parent,
    dataRoot,
    async cleanup() {
      if (originalDataRoot === undefined) delete process.env.LHY_CANVAS_DATA_DIR
      else process.env.LHY_CANVAS_DATA_DIR = originalDataRoot
      await rm(parent, { recursive: true, force: true })
    },
  }
}

export function makeRouteCandidate(label = "A") {
  const canvas = structuredClone(makeCanvas())
  for (const record of canvas.records) {
    if (record.typeName === "asset" && record.props && typeof record.props === "object") {
      const props = record.props as Record<string, unknown>
      if (props.src === "/canvas-assets/child.png") props.src = pngDataUrl
      if (props.src === "/canvas-assets/clip.mp4") props.src = MP4_DATA_URL
    }
    if (record.id === "shape:text" && record.props && typeof record.props === "object") {
      record.props = { ...record.props, text: `route-canvas-${label}` }
    }
  }
  const versions = structuredClone(makeVersions())
  for (const version of versions) {
    if (version.src === "/canvas-assets/child.png") version.src = pngDataUrl
  }
  return { canvas, versions }
}

export async function seedCurrentCanvas(label = "A") {
  return publishCurrentCanvas({
    action: undefined,
    baseRevision: null,
    acknowledgement: "browser-new",
    ...makeRouteCandidate(label),
  } as Parameters<typeof publishCurrentCanvas>[0])
}

export async function buildRouteArchive(label = "B") {
  return buildCanvasBackup({
    ...makeRouteCandidate(label),
    appVersion: "2.1.3",
    createdAt: "2026-08-12T10:00:00.000Z",
    reason: "manual",
  })
}

export function jsonRequest(url: string, method: "POST" | "PUT", body: unknown) {
  return new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
}

export async function jsonBody<T>(response: Response) {
  return (await response.json()) as T
}

export function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

export function expectNoStore(response: Response) {
  expect(response.headers.get("cache-control")).toBe("no-store")
}
