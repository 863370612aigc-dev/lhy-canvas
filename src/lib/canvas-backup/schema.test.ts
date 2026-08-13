import { describe, expect, it } from "vitest"

import {
  BackupContractError,
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  parseBackupManifest,
  sha256Hex,
} from "./schema"

const baseManifest = {
  format: "lhy-canvas-backup",
  schemaVersion: "1.0.0",
  appVersion: "2.1.3",
  createdAt: "2026-08-12T06:00:00.000Z",
  reason: "manual",
  revision: "a".repeat(64),
  canvas: { path: "canvas.tldr", sha256: "b".repeat(64), bytes: 1 },
  versions: { path: "versions.json", sha256: "c".repeat(64), bytes: 1 },
  assets: [],
}

describe("backup schema", () => {
  it("defines the v1 contract identifiers", () => {
    expect(BACKUP_FORMAT).toBe("lhy-canvas-backup")
    expect(BACKUP_SCHEMA_VERSION).toBe("1.0.0")
  })

  it("computes standard SHA-256 values in browser-safe code", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    )
  })

  it("parses an allowlisted manifest", () => {
    expect(parseBackupManifest(baseManifest)).toEqual(baseManifest)
  })

  it.each([
    ["missing schema", { ...baseManifest, schemaVersion: undefined }],
    ["unknown major", { ...baseManifest, schemaVersion: "2.0.0" }],
    ["unknown top-level field", { ...baseManifest, workspace: "SECRET_CANARY" }],
    [
      "unknown nested field",
      { ...baseManifest, canvas: { ...baseManifest.canvas, absolutePath: "C:\\secret" } },
    ],
  ])("rejects %s", (_label, input) => {
    expect(() => parseBackupManifest(input)).toThrow(BackupContractError)
  })
})
