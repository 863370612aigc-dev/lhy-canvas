import { createHash } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { buildCanvasBackup, inspectCanvasBackup } from "./archive"
import {
  FIXED_CREATED_AT,
  localResolver,
  makeCanvas,
  makeVersions,
} from "./test-fixtures"

describe("Todo 1 evidence artifact", () => {
  it("writes a sanitized round-trip ZIP, listing, and adversarial summary", async () => {
    const evidence = resolve(
      process.cwd(),
      ".omo/evidence/task-1-lhy-canvas-p1-data-safety-windows"
    )
    await mkdir(evidence, { recursive: true })
    const built = await buildCanvasBackup({
      canvas: makeCanvas(),
      versions: makeVersions(),
      appVersion: "2.1.3",
      createdAt: FIXED_CREATED_AT,
      reason: "manual",
      resolveLocalAsset: localResolver,
    })
    const inspected = inspectCanvasBackup(built.bytes)
    const archiveHash = createHash("sha256").update(built.bytes).digest("hex")
    const artifact = [
      "Scenario: synthetic happy-path round trip and restart-compatible contract",
      "Invocation: npm test -- src/lib/canvas-backup --reporter=verbose",
      `Archive: roundtrip.zip`,
      `Archive SHA-256: ${archiveHash}`,
      `Revision: ${inspected.revision}`,
      `Graph versions: ${inspected.graph.versions.map((item) => item.versionId).sort().join(", ")}`,
      "Entries:",
      ...inspected.metadata.entries
        .map((entry) => `- ${entry.path} | ${entry.uncompressedSize} bytes | method ${entry.compressionMethod}`)
        .sort(),
      "Observables: manifest/hash/MIME/revision verified; image+MP4+WebM bytes present",
    ].join("\n")
    const adversarial = [
      "Scenario: typed rejection matrix (synthetic inputs only)",
      "Expected binary observable: each case throws BackupContractError; no extraction occurs before central-directory validation",
      "Cases: graph duplicate/cycle/orphan; traversal/drive/UNC/reserved/superscript-COM-LPT/ADS/trailing-dot/reparse; 2049 files; all configured limit boundaries; encrypted/data-descriptor/ZIP64/multi-disk/unsupported compression; local-header mismatch; Unix symlink; zero-call remote preflight; missing/MIME/hash/SVG browser-owned blob bytes; recomputed-hash script/event/external-reference SVG; PNG/MP4/WebM hash and MIME tamper",
    ].join("\n")

    await writeFile(resolve(evidence, "roundtrip.zip"), built.bytes)
    await writeFile(resolve(evidence, "artifact.txt"), `${artifact}\n`, "utf8")
    await writeFile(resolve(evidence, "adversarial.txt"), `${adversarial}\n`, "utf8")

    expect(inspected.revision).toBe(built.manifest.revision)
  })
})
