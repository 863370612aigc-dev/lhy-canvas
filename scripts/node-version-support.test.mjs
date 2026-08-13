import { createRequire } from "node:module"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  SUPPORTED_NODE_RANGE,
  describeNodeVersionFailure,
  isSupportedNodeVersion,
  parseNodeVersion,
} from "./node-version-support.mjs"

const checkScript = fileURLToPath(new URL("./node-version-support.mjs", import.meta.url))

function runCheck(version) {
  try {
    const stdout = execFileSync(process.execPath, [checkScript, "--check", version], {
      encoding: "utf8",
    })
    return { code: 0, stdout }
  } catch (error) {
    return { code: error.status, stdout: String(error.stdout ?? "") }
  }
}

describe("node version support", () => {
  it("parses versions with and without the v prefix and ignores prerelease tags", () => {
    expect(parseNodeVersion("v20.19.0")).toEqual({ major: 20, minor: 19, patch: 0 })
    expect(parseNodeVersion("22.12.3")).toEqual({ major: 22, minor: 12, patch: 3 })
    expect(parseNodeVersion(" v24.14.1\n")).toEqual({ major: 24, minor: 14, patch: 1 })
    expect(parseNodeVersion("v25.0.0-nightly20260101")).toEqual({ major: 25, minor: 0, patch: 0 })
    expect(parseNodeVersion("not-a-version")).toBeNull()
    expect(parseNodeVersion(undefined)).toBeNull()
  })

  it("rejects every runtime below the locked toolchain floor", () => {
    for (const version of ["v16.20.2", "v18.20.8", "v20.0.0", "v20.8.1", "v20.9.0", "v20.18.3"]) {
      expect(isSupportedNodeVersion(version), version).toBe(false)
    }
  })

  it("rejects the 21.x line and 22.x below 22.12 because vite excludes them", () => {
    for (const version of ["v21.0.0", "v21.7.3", "v22.0.0", "v22.11.0"]) {
      expect(isSupportedNodeVersion(version), version).toBe(false)
    }
  })

  it("accepts 20.19+, 22.12+, and newer major lines", () => {
    for (const version of ["v20.19.0", "v20.19.5", "v20.99.0", "v22.12.0", "v24.14.1", "v26.0.0"]) {
      expect(isSupportedNodeVersion(version), version).toBe(true)
    }
  })

  it("accepts the runtime currently executing the test suite", () => {
    expect(isSupportedNodeVersion(process.version)).toBe(true)
  })

  it("names the offending version and a concrete remediation without leaking paths", () => {
    const message = describeNodeVersionFailure("v18.20.8")
    expect(message).toContain("18.20.8")
    expect(message).toContain(SUPPORTED_NODE_RANGE)
    expect(message).toContain("https://nodejs.org/")
    expect(message).not.toMatch(/[A-Za-z]:\\/)
  })

  it("stays aligned with the strictest engines field in the locked dependency tree", () => {
    const require = createRequire(import.meta.url)
    let viteEngines
    try {
      viteEngines = require("vite/package.json").engines
    } catch {
      return
    }
    expect(viteEngines.node).toBe(SUPPORTED_NODE_RANGE)
  })

  it("exposes a CLI contract the launchers can rely on", () => {
    const accepted = runCheck("v22.12.0")
    expect(accepted.code).toBe(0)
    expect(accepted.stdout).toContain("22.12.0")

    const rejected = runCheck("v20.9.0")
    expect(rejected.code).toBe(1)
    expect(rejected.stdout).toContain("20.9.0")
    expect(rejected.stdout).toContain("https://nodejs.org/")
  })

  it("rejects an unreadable version string through the CLI instead of passing it through", () => {
    const result = runCheck("garbage")
    expect(result.code).toBe(1)
    expect(result.stdout).toContain("https://nodejs.org/")
  })
})
