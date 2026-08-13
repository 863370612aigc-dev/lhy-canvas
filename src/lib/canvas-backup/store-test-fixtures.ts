import { createHash } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { MP4_BYTES, PNG_BYTES, localResolver, makeCanvas, makeVersions } from "./test-fixtures"

export const VALID_MP4_BYTES = Uint8Array.from(
  Buffer.from("000000186674797061766331000000006176633169736f6d", "hex")
)

export type MutableClock = {
  now: () => Date
  set: (value: string) => void
  advance: (milliseconds: number) => void
}

export function createMutableClock(initial = "2026-08-12T06:00:00.000Z"): MutableClock {
  let milliseconds = Date.parse(initial)
  return {
    now: () => new Date(milliseconds),
    set: (value) => {
      milliseconds = Date.parse(value)
    },
    advance: (value) => {
      milliseconds += value
    },
  }
}

export function makeStoreCanvas(label = "A") {
  const canvas = makeCanvas()
  const text = canvas.records.find((record) => record.id === "shape:text")
  if (!text || typeof text.props !== "object" || text.props === null) {
    throw new Error("synthetic text record is missing")
  }
  text.props = { ...text.props, text: `synthetic-revision-${label}` }
  return canvas
}

export function makeStoreVersions() {
  return makeVersions()
}

export function storeAssetResolver(url: string) {
  if (url === "/canvas-assets/clip.mp4") {
    return Promise.resolve({ bytes: VALID_MP4_BYTES, mimeType: "video/mp4" })
  }
  return localResolver(url)
}

export function rejectedAssetResolver(url: string) {
  if (url === "/canvas-assets/child.png") {
    throw new Error("C:\\private\\operator\\secret.png")
  }
  return storeAssetResolver(url)
}

export async function makeTemporaryStore(prefix: string) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  return {
    root,
    options: {
      dataRoot: join(root, "data-root"),
      repositoryRoot: process.cwd(),
      appVersion: "2.1.3",
      resolveLocalAsset: storeAssetResolver,
    },
    cleanup: () => rm(root, { recursive: true, force: true }),
  }
}

export function sha256(input: Uint8Array | Buffer | string) {
  return createHash("sha256").update(input).digest("hex")
}

export function expectPortableValue(value: unknown, forbiddenRoot?: string) {
  const serialized = JSON.stringify(value)
  if (forbiddenRoot && serialized.includes(forbiddenRoot)) {
    throw new Error("value disclosed the injected store root")
  }
  for (const forbidden of [
    "LHY_CANVAS_DATA_DIR",
    "repositoryRoot",
    "workspace.json",
    "apiKey",
    "ENV_SECRET_CANARY",
    "WORKSPACE_SECRET_CANARY",
  ]) {
    if (serialized.includes(forbidden)) throw new Error(`value disclosed ${forbidden}`)
  }
}

export { MP4_BYTES, PNG_BYTES }
