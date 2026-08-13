import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { BackupContractError } from "./schema"
import {
  assertNoReparseComponents,
  createFreshStagingRoot,
  validateArchiveEntryPath,
  validateCanvasAssetUrl,
} from "./paths"

const cleanupRoots: string[] = []

afterEach(async () => {
  await Promise.all(cleanupRoots.splice(0).map((root) => rm(root, { force: true, recursive: true })))
})

describe("Windows-safe backup paths", () => {
  it.each([
    "",
    "/absolute",
    "C:/escape",
    "C:\\escape",
    "\\\\server\\share\\escape",
    "../escape",
    "safe/../escape",
    "safe\\file.png",
    "safe/file:stream",
    "safe/file?.png",
    "safe/file*.png",
    "safe/file<name>.png",
    'safe/file"name.png',
    "safe/file|name.png",
    "safe/file\0.png",
    "CON",
    "con.txt",
    "safe/PRN.png",
    "COM\u00B9.txt",
    "COM\u00B2",
    "COM\u00B3.log",
    "LPT\u00B9.txt",
    "LPT\u00B2",
    "LPT\u00B3.log",
    "safe/trailing.",
    "safe/trailing ",
    "safe//changed.png",
    "safe/./changed.png",
    "safe/Å.png",
  ])("rejects unsafe or normalization-changing path %j", (value) => {
    expect(() => validateArchiveEntryPath(value)).toThrow(BackupContractError)
  })

  it.each([
    "manifest.json",
    "canvas.tldr",
    "versions.json",
    `assets/${"a".repeat(64)}.png`,
    "safe/中文 file.webm",
  ])("accepts safe relative path %j", (value) => {
    expect(validateArchiveEntryPath(value)).toBe(value)
  })

  it("accepts only one-segment same-origin canvas asset URLs", () => {
    expect(validateCanvasAssetUrl("/canvas-assets/file-name_1.png")).toBe("file-name_1.png")
    for (const value of [
      "/canvas-assets/../escape.png",
      "/canvas-assets/nested/file.png",
      "/canvas-assets/C:%5Cescape",
      "/canvas-assets/nested%2Ffile.png",
      "/canvas-assets/file%3Fquery.png",
      "/canvas-assets/con.png",
      "https://example.invalid/a.png",
      "blob:http://localhost/id",
    ]) {
      expect(() => validateCanvasAssetUrl(value)).toThrow(BackupContractError)
    }
  })

  it("creates a new staging directory and rejects reuse", async () => {
    const parent = await mkdtemp(join(tmpdir(), "lhy-backup-paths-"))
    cleanupRoots.push(parent)
    const first = await createFreshStagingRoot(parent, "stage-one")
    await writeFile(join(first, "sentinel"), "synthetic")
    await expect(createFreshStagingRoot(parent, "stage-one")).rejects.toMatchObject({
      code: "staging-exists",
    })
  })

  it("rejects symlink or junction traversal before containment use", async () => {
    const root = await mkdtemp(join(tmpdir(), "lhy-backup-reparse-"))
    const outside = await mkdtemp(join(tmpdir(), "lhy-backup-outside-"))
    cleanupRoots.push(root, outside)
    await mkdir(join(root, "safe"))
    const link = join(root, "safe", "junction")
    await symlink(outside, link, process.platform === "win32" ? "junction" : "dir")
    await expect(assertNoReparseComponents(join(link, "future"), root)).rejects.toMatchObject({
      code: "reparse-path",
    })
  })
})
