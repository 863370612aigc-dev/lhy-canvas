/**
 * Single source of truth for the Node.js runtime the LHY Canvas launchers accept.
 *
 * The floor is the strictest `engines` field in the locked dependency tree
 * (vite 8, pulled in by vitest). It is deliberately narrower than a flat
 * ">=20.19.0": the 21.x line and 22.0-22.11 satisfy neither half of the range,
 * so accepting them would only move the failure to `npm ci` / build time.
 *
 * Kept as plain ES2019-compatible ESM with no third-party dependencies so that
 * an outdated runtime can still parse and execute it well enough to reject
 * itself.
 */

import path from "node:path"
import { fileURLToPath } from "node:url"

export const SUPPORTED_NODE_RANGE = "^20.19.0 || >=22.12.0"

export const RECOMMENDED_NODE_DOWNLOAD = "https://nodejs.org/"

/**
 * @param {unknown} raw
 * @returns {{ major: number, minor: number, patch: number } | null}
 */
export function parseNodeVersion(raw) {
  if (typeof raw !== "string") {
    return null
  }
  const match = /^\s*v?(\d+)\.(\d+)\.(\d+)/.exec(raw)
  if (!match) {
    return null
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  }
}

/**
 * @param {unknown} raw
 * @returns {boolean}
 */
export function isSupportedNodeVersion(raw) {
  const version = parseNodeVersion(raw)
  if (!version) {
    return false
  }
  if (version.major === 20) {
    return version.minor >= 19
  }
  if (version.major === 22) {
    return version.minor >= 12
  }
  return version.major >= 23
}

/**
 * Operator-facing remediation. Never includes a filesystem path.
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function describeNodeVersionFailure(raw) {
  const version = parseNodeVersion(raw)
  const current = version
    ? version.major + "." + version.minor + "." + version.patch
    : "无法识别（" + String(raw === undefined || raw === null ? "" : raw).trim() + "）"
  return (
    "需要 Node.js " +
    SUPPORTED_NODE_RANGE +
    "，即 20.19.0 及以上的 20.x，或 22.12.0 及以上；21.x 与 22.0-22.11 不受支持。" +
    "当前版本：" +
    current +
    "。请安装 Node.js 22.12 LTS 或更高版本后重新启动：" +
    RECOMMENDED_NODE_DOWNLOAD
  )
}

function runCli(argv) {
  const args = argv.slice(2)
  if (args[0] !== "--check") {
    process.stdout.write("用法: node scripts/node-version-support.mjs --check [版本号]\n")
    return 2
  }
  const candidate = args.length > 1 ? args[1] : process.version
  if (!isSupportedNodeVersion(candidate)) {
    process.stdout.write(describeNodeVersionFailure(candidate) + "\n")
    return 1
  }
  const version = parseNodeVersion(candidate)
  process.stdout.write(version.major + "." + version.minor + "." + version.patch + "\n")
  return 0
}

function isExecutedDirectly() {
  try {
    if (typeof process === "undefined" || !Array.isArray(process.argv)) {
      return false
    }
    if (typeof process.argv[1] !== "string" || process.argv[1].length === 0) {
      return false
    }
    return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1])
  } catch {
    return false
  }
}

if (isExecutedDirectly()) {
  process.exitCode = runCli(process.argv)
}
