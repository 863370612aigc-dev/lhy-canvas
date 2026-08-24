import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

const launcherSource = readFileSync(
  resolve(process.cwd(), "scripts", "Start-LHYCanvas.ps1"),
  "utf8"
)
const workspaceSource = readFileSync(
  resolve(process.cwd(), "pnpm-workspace.yaml"),
  "utf8"
)

describe("LHY Canvas Windows launcher", () => {
  it("uses the workspace pnpm lock without destructive npm reinstall", () => {
    expect(launcherSource).toContain('Get-Command "pnpm.cmd"')
    expect(launcherSource).toContain('Get-FileSha256 "pnpm-lock.yaml"')
    expect(launcherSource).toContain('Invoke-Pnpm @("install", "--frozen-lockfile")')
    expect(launcherSource).not.toContain("npm ci")
    expect(launcherSource).toContain('(Join-Path $projectRoot "pnpm-workspace.yaml")')
  })

  it("recognizes pnpm-owned production processes before replacing them", () => {
    expect(launcherSource).toContain('(?i)next|npm|pnpm')
  })

  it("passes production server flags using pnpm argument semantics", () => {
    expect(launcherSource).toContain(
      'Invoke-Pnpm @("run", "start", "--hostname", "127.0.0.1", "--port", $port)'
    )
    expect(launcherSource).not.toContain("run start -- --hostname")
  })

  it("falls back to corepack when pnpm is not on PATH", () => {
    expect(launcherSource).toContain('Get-Command "corepack.cmd"')
    expect(launcherSource).toContain('Prefix = @("pnpm")')
    expect(launcherSource).toContain('COREPACK_ENABLE_DOWNLOAD_PROMPT')
    expect(launcherSource).toContain("npm install -g pnpm")
  })

  it("allows the two native dependency build scripts required by production", () => {
    expect(workspaceSource).toContain("sharp: true")
    expect(workspaceSource).toContain("unrs-resolver: true")
  })
})
