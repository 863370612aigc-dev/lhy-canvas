import { describe, expect, it } from "vitest"

import { normalizeProjectName, projectNameFromMeta, withProjectName } from "./project-metadata"

describe("project metadata", () => {
  it("keeps a useful fallback for blank project names", () => {
    expect(normalizeProjectName("   ")).toBe("未命名项目")
    expect(normalizeProjectName("  我的分镜  ")).toBe("我的分镜")
  })

  it("round-trips the project name without overwriting unrelated document metadata", () => {
    const next = withProjectName({ versions: 3 }, "  新项目  ")
    expect(next).toEqual({ versions: 3, projectName: "新项目" })
    expect(projectNameFromMeta(next)).toBe("新项目")
    expect(projectNameFromMeta(null)).toBe("未命名项目")
  })
})
