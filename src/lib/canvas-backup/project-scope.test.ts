import { join } from "node:path"
import { tmpdir } from "node:os"

import { describe, expect, it } from "vitest"

import { canvasBackupAreaPath, validateCanvasProjectId } from "./project-scope"

describe("canvas backup project scope", () => {
  it("keeps legacy paths and isolates every new project", () => {
    const dataRoot = join(tmpdir(), "lhy-project-scope")

    expect(canvasBackupAreaPath("current", { dataRoot })).toBe(join(dataRoot, "data", "current"))
    expect(canvasBackupAreaPath("backup", { dataRoot, projectId: "legacy" })).toBe(join(dataRoot, "backups"))
    expect(canvasBackupAreaPath("current", { dataRoot, projectId: "project-a" })).toBe(
      join(dataRoot, "projects", "project-a", "data", "current"),
    )
    expect(canvasBackupAreaPath("current", { dataRoot, projectId: "project-b" })).not.toBe(
      canvasBackupAreaPath("current", { dataRoot, projectId: "project-a" }),
    )
  })

  it("rejects traversal and accepts the fixed legacy id", () => {
    expect(validateCanvasProjectId("legacy")).toBeUndefined()
    expect(validateCanvasProjectId("project-123")).toBe("project-123")
    expect(() => validateCanvasProjectId("../escape")).toThrow("项目标识无效")
    expect(() => validateCanvasProjectId("Project A")).toThrow("项目标识无效")
  })
})
