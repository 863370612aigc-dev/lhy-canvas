import {
  mkdir,
  mkdtemp,
  rm,
  symlink,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import {
  ensureUserDataArea,
  getUserDataAreaPath,
  resolveUserDataRoot,
  type UserDataArea,
} from "./user-data-root"

const temporaryRoots: string[] = []

async function temporaryRoot(prefix: string) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  temporaryRoots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) =>
      rm(root, { recursive: true, force: true })
    )
  )
})

describe("resolveUserDataRoot", () => {
  it("uses the operator override before platform defaults", () => {
    const repositoryRoot = join(tmpdir(), "lhy-repository")
    const override = join(tmpdir(), "lhy-operator-data")

    expect(
      resolveUserDataRoot({
        env: {
          LHY_CANVAS_DATA_DIR: override,
          LOCALAPPDATA: join(tmpdir(), "ignored-local-app-data"),
        },
        homeDirectory: join(tmpdir(), "ignored-home"),
        platform: "win32",
        repositoryRoot,
      })
    ).toBe(override)
  })

  it("uses standard deterministic roots for Windows, macOS, and Linux", () => {
    const repositoryRoot = join(tmpdir(), "lhy-repository")
    const homeDirectory = join(tmpdir(), "lhy-home")
    const localAppData = join(tmpdir(), "lhy-local-app-data")
    const xdgDataHome = join(tmpdir(), "lhy-xdg-data")

    expect(
      resolveUserDataRoot({
        env: { LOCALAPPDATA: localAppData },
        homeDirectory,
        platform: "win32",
        repositoryRoot,
      })
    ).toBe(join(localAppData, "LHY Canvas"))
    expect(
      resolveUserDataRoot({
        env: {},
        homeDirectory,
        platform: "darwin",
        repositoryRoot,
      })
    ).toBe(join(homeDirectory, "Library", "Application Support", "LHY Canvas"))
    expect(
      resolveUserDataRoot({
        env: { XDG_DATA_HOME: xdgDataHome },
        homeDirectory,
        platform: "linux",
        repositoryRoot,
      })
    ).toBe(join(xdgDataHome, "LHY Canvas"))
    expect(
      resolveUserDataRoot({
        env: {},
        homeDirectory,
        platform: "linux",
        repositoryRoot,
      })
    ).toBe(join(homeDirectory, ".local", "share", "LHY Canvas"))
  })
})

describe("ensureUserDataArea", () => {
  it("rejects roots inside every repository-owned forbidden directory", async () => {
    const repositoryRoot = await temporaryRoot("lhy-forbidden-repository-")
    const forbiddenRoots = [
      repositoryRoot,
      join(repositoryRoot, "public"),
      join(repositoryRoot, ".next"),
      join(repositoryRoot, "node_modules"),
      join(repositoryRoot, ".lhy-canvas"),
    ]

    for (const forbiddenRoot of forbiddenRoots) {
      await expect(
        ensureUserDataArea("asset", {
          dataRoot: join(forbiddenRoot, "nested-user-data"),
          repositoryRoot,
        })
      ).rejects.toMatchObject({ code: "forbidden-user-data-root" })
    }
  })

  it("rejects a root symlink or Windows junction before creating data", async () => {
    const parent = await temporaryRoot("lhy-linked-root-")
    const repositoryRoot = await temporaryRoot("lhy-linked-repository-")
    const target = join(parent, "target")
    const linkedRoot = join(parent, "linked-root")
    await mkdir(target)
    await symlink(target, linkedRoot, process.platform === "win32" ? "junction" : "dir")

    await expect(
      ensureUserDataArea("asset", { dataRoot: linkedRoot, repositoryRoot })
    ).rejects.toMatchObject({ code: "unsafe-reparse-point" })
  })

  it("identifies a broken root junction before realpath resolution", async () => {
    const parent = await temporaryRoot("lhy-broken-root-")
    const repositoryRoot = await temporaryRoot("lhy-broken-repository-")
    const target = join(parent, "removed-target")
    const linkedRoot = join(parent, "broken-root")
    await mkdir(target)
    await symlink(target, linkedRoot, process.platform === "win32" ? "junction" : "dir")
    await rm(target, { recursive: true })

    await expect(
      ensureUserDataArea("asset", { dataRoot: linkedRoot, repositoryRoot })
    ).rejects.toMatchObject({ code: "unsafe-reparse-point" })
  })

  it("rejects symlink or junction traversal for every storage class", async () => {
    const parent = await temporaryRoot("lhy-area-links-")
    const repositoryRoot = await temporaryRoot("lhy-area-repository-")
    const target = join(parent, "outside-target")
    await mkdir(target)
    const areas: UserDataArea[] = [
      "asset",
      "current",
      "backup",
      "journal",
      "staging",
    ]

    for (const area of areas) {
      const dataRoot = join(parent, `store-${area}`)
      const areaPath = getUserDataAreaPath(area, {
        dataRoot,
        repositoryRoot,
      })
      await mkdir(dirname(areaPath), { recursive: true })
      await symlink(
        target,
        areaPath,
        process.platform === "win32" ? "junction" : "dir"
      )

      await expect(
        ensureUserDataArea(area, { dataRoot, repositoryRoot })
      ).rejects.toMatchObject({ code: "unsafe-reparse-point" })
    }
  })

  it("identifies broken junctions for every storage class", async () => {
    const parent = await temporaryRoot("lhy-broken-area-links-")
    const repositoryRoot = await temporaryRoot("lhy-broken-area-repository-")
    const areas: UserDataArea[] = [
      "asset",
      "current",
      "backup",
      "journal",
      "staging",
    ]

    for (const area of areas) {
      const dataRoot = join(parent, `broken-store-${area}`)
      const areaPath = getUserDataAreaPath(area, { dataRoot, repositoryRoot })
      const target = join(parent, `removed-${area}`)
      await mkdir(dirname(areaPath), { recursive: true })
      await mkdir(target)
      await symlink(
        target,
        areaPath,
        process.platform === "win32" ? "junction" : "dir"
      )
      await rm(target, { recursive: true })

      await expect(
        ensureUserDataArea(area, { dataRoot, repositoryRoot })
      ).rejects.toMatchObject({ code: "unsafe-reparse-point" })
    }
  })
})
