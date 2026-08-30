import { describe, expect, it } from "vitest"

import type { ImageVersion } from "@/lib/canvas/types"
import {
  LEGACY_PROMPT_NODE_REF,
  agentArtifactMeta,
  matchesAgentPromptNode,
  mergeAgentImageVersions,
  resolveAgentBatchStatus,
} from "./apply-rules"

const version = (versionId: string, prompt = "一只猫"): ImageVersion => ({
  versionId,
  prompt,
  src: `data:image/png;base64,${versionId}`,
  width: 512,
  height: 512,
  createdAt: "2026-08-30T10:00:00.000Z",
})

describe("agent batch status", () => {
  it("reports a clean run as applied", () => {
    expect(resolveAgentBatchStatus({ resultCount: 3, errorCount: 0 })).toBe("applied")
  })

  it("reports a run that produced something despite errors as partial", () => {
    expect(resolveAgentBatchStatus({ resultCount: 2, errorCount: 1 })).toBe("partial")
  })

  it("reports a run that produced nothing as rejected", () => {
    expect(resolveAgentBatchStatus({ resultCount: 0, errorCount: 4 })).toBe("rejected")
  })

  it("never calls a run applied while an error stands", () => {
    for (const resultCount of [1, 5, 50]) {
      expect(resolveAgentBatchStatus({ resultCount, errorCount: 1 })).not.toBe("applied")
    }
  })

  it("treats an empty result as rejected even with nothing thrown", () => {
    // Documented deliberately: today every batch leads with a create command,
    // so this cannot arise. If a connect/focus-only batch ever becomes
    // possible it would report a failure that never happened, and this rule is
    // where that gets fixed.
    expect(resolveAgentBatchStatus({ resultCount: 0, errorCount: 0 })).toBe("rejected")
  })
})

describe("agent image versions", () => {
  it("appends results the canvas has not seen", () => {
    const merged = mergeAgentImageVersions([version("a")], [version("b")])
    expect(merged.map((item) => item.versionId)).toEqual(["a", "b"])
  })

  it("replaces rather than duplicates when a task is run again", () => {
    // A re-run hands back the same version ids; appending would grow the list
    // with duplicates all pointing at one image.
    const merged = mergeAgentImageVersions(
      [version("a", "旧提示词"), version("b")],
      [version("a", "新提示词")]
    )
    expect(merged.map((item) => item.versionId)).toEqual(["b", "a"])
    expect(merged.find((item) => item.versionId === "a")?.prompt).toBe("新提示词")
  })

  it("puts the newest results last", () => {
    const merged = mergeAgentImageVersions([version("a")], [version("b"), version("c")])
    expect(merged.at(-1)?.versionId).toBe("c")
  })

  it("leaves the list alone when a batch produced no images", () => {
    const current = [version("a")]
    expect(mergeAgentImageVersions(current, [])).toEqual(current)
  })

  it("does not mutate the list it was given", () => {
    const current = [version("a")]
    mergeAgentImageVersions(current, [version("a", "改写")])
    expect(current[0].prompt).toBe("一只猫")
  })
})

describe("prompt node matching", () => {
  it("matches the node written for this task and ref", () => {
    expect(
      matchesAgentPromptNode({
        meta: { agentTaskId: "task-1", agentPromptNodeRef: "shot-2" },
        taskId: "task-1",
        nodeRef: "shot-2",
      })
    ).toBe(true)
  })

  it("never reuses a node belonging to another task", () => {
    expect(
      matchesAgentPromptNode({
        meta: { agentTaskId: "task-2", agentPromptNodeRef: "shot-2" },
        taskId: "task-1",
        nodeRef: "shot-2",
      })
    ).toBe(false)
  })

  it("adopts a node stored before prompt nodes carried a ref", () => {
    // Otherwise a second professional-prompt node would appear beside it.
    expect(
      matchesAgentPromptNode({
        meta: { agentTaskId: "task-1" },
        taskId: "task-1",
        nodeRef: LEGACY_PROMPT_NODE_REF,
      })
    ).toBe(true)
  })

  it("does not hand a ref-less legacy node to some other ref", () => {
    expect(
      matchesAgentPromptNode({
        meta: { agentTaskId: "task-1" },
        taskId: "task-1",
        nodeRef: "shot-2",
      })
    ).toBe(false)
  })

  it("keeps a node that already has a ref out of the legacy path", () => {
    expect(
      matchesAgentPromptNode({
        meta: { agentTaskId: "task-1", agentPromptNodeRef: "shot-2" },
        taskId: "task-1",
        nodeRef: LEGACY_PROMPT_NODE_REF,
      })
    ).toBe(false)
  })
})

describe("agent artifact provenance", () => {
  it("stamps the task and artifact onto the node", () => {
    expect(agentArtifactMeta({ taskId: "task-1", artifactId: "artifact-9" })).toEqual({
      agentTaskId: "task-1",
      agentArtifactId: "artifact-9",
    })
  })

  it("keeps the meta the shape already carried", () => {
    const meta = agentArtifactMeta({
      existingMeta: { kind: "image-holder", latestVersionId: "v1" },
      taskId: "task-1",
      artifactId: "artifact-9",
    })
    expect(meta.kind).toBe("image-holder")
    expect(meta.latestVersionId).toBe("v1")
  })

  it("gives the holder and the image identical provenance", () => {
    // Either shape may be the one the user selects; both must trace back to
    // the same task and artifact.
    const shared = { taskId: "task-1", artifactId: "artifact-9" }
    const holder = agentArtifactMeta({ existingMeta: { kind: "image-holder" }, ...shared })
    const image = agentArtifactMeta({ existingMeta: { kind: "generated-image" }, ...shared })
    expect(holder.agentTaskId).toBe(image.agentTaskId)
    expect(holder.agentArtifactId).toBe(image.agentArtifactId)
  })
})
