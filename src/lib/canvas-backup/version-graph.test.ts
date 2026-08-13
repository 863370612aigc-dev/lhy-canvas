import { describe, expect, it } from "vitest"

import { BackupContractError } from "./schema"
import {
  attachRuntimeVersionsToDocument,
  buildVersionGraph,
  canonicalizeRuntimeVersions,
  computeCanvasRevision,
  normalizeDocumentScopeCanvas,
  rehydrateRuntimeVersions,
} from "./version-graph"
import { makeCanvas, makeVersions } from "./test-fixtures"

describe("persisted canvas version graph", () => {
  it("canonicalizes, embeds, serializes, and exactly rehydrates runtime versions", () => {
    const versions = makeVersions()
    const canvas = attachRuntimeVersionsToDocument(makeCanvas(), versions)
    const restarted = JSON.parse(JSON.stringify(canvas))

    expect(rehydrateRuntimeVersions(restarted)).toEqual(canonicalizeRuntimeVersions(versions))
    const document = restarted.records.find(
      (record: { id?: string }) => record.id === "document:document"
    )
    expect(document.meta.lhyImageVersionsV1).toEqual({
      schemaVersion: 1,
      versions: canonicalizeRuntimeVersions(versions),
    })
    expect(document.meta.retained).toBe("document metadata")
  })

  it("keeps only document-scope records and prunes unused assets", () => {
    const canvas = makeCanvas({ includeSession: true })
    canvas.records.push({
      id: "asset:unused",
      typeName: "asset",
      type: "image",
      props: { src: "https://example.invalid/unused.png" },
      meta: {},
    })
    const normalized = normalizeDocumentScopeCanvas(canvas)

    expect(new Set(normalized.records.map((record) => record.typeName))).toEqual(
      new Set(["document", "page", "shape", "asset"])
    )
    expect(normalized.records.some((record) => record.id === "asset:unused")).toBe(false)
    expect(JSON.stringify(normalized)).not.toContain("readonly")
    expect(JSON.stringify(normalized)).not.toContain("selection")
    expect(JSON.stringify(normalized)).not.toContain("camera")
  })

  it("makes revision invariant to session state, record order, and object key order", () => {
    const versions = makeVersions()
    const plain = normalizeDocumentScopeCanvas(
      attachRuntimeVersionsToDocument(makeCanvas(), versions)
    )
    const withSession = normalizeDocumentScopeCanvas(
      attachRuntimeVersionsToDocument(makeCanvas({ includeSession: true }), versions)
    )
    const reversed = { ...plain, records: [...plain.records].reverse() }
    const graph = buildVersionGraph(plain, versions)

    expect(computeCanvasRevision(plain, graph)).toBe(computeCanvasRevision(withSession, graph))
    expect(computeCanvasRevision(plain, graph)).toBe(computeCanvasRevision(reversed, graph))
  })

  it("preserves only metadata actually evidenced by legacy records", () => {
    const canvas = makeCanvas()
    const graph = buildVersionGraph(canvas, [])
    const legacy = graph.versions.find((version) => version.versionId === "version-child")

    expect(legacy).toMatchObject({
      versionId: "version-child",
      parentVersionId: "version-parent",
      prompt: "child prompt",
      origin: "record",
    })
    expect(legacy).not.toHaveProperty("feedback")
    expect(legacy).not.toHaveProperty("createdAt")
  })

  it("represents legacy/external roots and missing parents explicitly", () => {
    const canvas = makeCanvas()
    const shape = canvas.records.find((record) => record.id === "shape:parent")!
    const asset = canvas.records.find((record) => record.id === "asset:parent")!
    shape.meta = { parentVersionId: "missing-parent" }
    asset.meta = {}
    const graph = buildVersionGraph(canvas, [])

    expect(graph.versions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ versionId: "external:shape:parent", origin: "legacy" }),
        expect.objectContaining({ versionId: "missing-parent", origin: "missing-parent" }),
      ])
    )
  })

  it("closes image and video shapes over their asset records", () => {
    const canvas = makeCanvas()
    const graph = buildVersionGraph(canvas, makeVersions())

    expect(graph.mediaReferences).toHaveLength(5)
    expect(graph.mediaReferences.map((item) => item.kind).sort()).toEqual([
      "image",
      "image",
      "image",
      "video",
      "video",
    ])
    expect(graph.mediaReferences.every((item) => item.assetId && item.src)).toBe(true)
  })

  it("rejects missing media assets and conflicting version sources", () => {
    const missing = makeCanvas()
    missing.records = missing.records.filter((record) => record.id !== "asset:child")
    expect(() => buildVersionGraph(missing, makeVersions())).toThrow(
      expect.objectContaining<Partial<BackupContractError>>({ code: "graph-asset-missing" })
    )

    const conflict = makeVersions().map((version) =>
      version.versionId === "version-child"
        ? { ...version, src: "/canvas-assets/different.png" }
        : version
    )
    expect(() => buildVersionGraph(makeCanvas(), conflict)).toThrow(
      expect.objectContaining<Partial<BackupContractError>>({ code: "graph-conflict" })
    )
  })

  it("rejects malformed or unknown persisted version metadata", () => {
    const canvas = makeCanvas()
    const document = canvas.records.find((record) => record.id === "document:document")!
    document.meta = {
      lhyImageVersionsV1: { schemaVersion: 2, versions: [] },
    }
    expect(() => rehydrateRuntimeVersions(canvas)).toThrow(
      expect.objectContaining<Partial<BackupContractError>>({ code: "graph-invalid" })
    )
  })

  it.each([
    [
      "duplicate ids",
      () => [...makeVersions(), { ...makeVersions()[0] }],
      "graph-duplicate",
    ],
    [
      "cycles",
      () =>
        makeVersions().map((version) =>
          version.versionId === "version-parent"
            ? { ...version, parentVersionId: "version-child" }
            : version
        ),
      "graph-cycle",
    ],
    [
      "orphan components",
      () => [
        ...makeVersions(),
        {
          versionId: "orphan",
          prompt: "orphan",
          src: "data:image/png;base64,iVBORw0KGgo=",
          width: 1,
          height: 1,
          createdAt: "2026-08-12T00:00:00.000Z",
        },
      ],
      "graph-orphan",
    ],
  ])("rejects %s", (_label, versions, code) => {
    expect(() => buildVersionGraph(makeCanvas(), versions())).toThrow(
      expect.objectContaining<Partial<BackupContractError>>({ code })
    )
  })
})
