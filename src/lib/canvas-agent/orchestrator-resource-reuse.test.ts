import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("./context/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./context/store")>()
  return {
    ...actual,
    getStoredCanvasContextSnapshot: vi.fn(actual.getStoredCanvasContextSnapshot),
  }
})

const { createStoredCanvasContextSnapshot, getStoredCanvasContextSnapshot } =
  await import("./context/store")
const { runAgentTaskTick, runAgentTaskUntilYield } = await import("./orchestrator")
const { createAgentTask } = await import("./task-machine")
const { createStoredAgentTask } = await import("./task-store")

const roots: string[] = []
const now = "2026-07-26T08:00:00.000Z"
const readSnapshot = vi.mocked(getStoredCanvasContextSnapshot)

beforeEach(() => {
  readSnapshot.mockClear()
})

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))
  )
})

async function createRoot() {
  const root = await mkdtemp(join(tmpdir(), "asui-agent-resources-"))
  roots.push(root)
  return root
}

async function seedContext(root: string, id: string) {
  await createStoredCanvasContextSnapshot(
    {
      id,
      createdAt: now,
      scope: "selection",
      selectedNodeId: "image-current",
      sourceNode: {
        id: "image-current",
        kind: "image",
        bounds: { x: 100, y: 100, w: 640, h: 480 },
        media: {
          referenceType: "url",
          mediaType: "image",
          src: "https://example.test/current-image.png",
          width: 640,
          height: 480,
        },
        referenceIds: [],
      },
      annotations: [],
      connectedNodes: [],
      references: [],
    },
    root
  )
}

function dependencies(root: string) {
  return {
    root,
    apiOrigin: "http://localhost:3030",
    now: () => now,
    createId: (prefix: string) => `${prefix}-fixed`,
    imageAdapter: {
      generate: vi.fn(async () => [
        {
          kind: "image" as const,
          versionId: "version-1",
          src: "https://example.test/result.png",
          prompt: "生成海报",
          width: 1024,
          height: 1024,
          createdAt: now,
        },
      ]),
    },
    videoAdapter: { create: vi.fn(), poll: vi.fn() },
  }
}

describe("reading the canvas snapshot", () => {
  it("reads it once for a whole request, not once per status", async () => {
    // `understanding`, `reading-canvas` and `compiling-prompt` all want the
    // same snapshot, and the middle one throws its copy away — it exists only
    // so the task list can show that step.
    const root = await createRoot()
    await seedContext(root, "context-reuse")
    const task = createAgentTask(
      {
        userInstruction: "生成一张海报",
        executionMode: "auto",
        contextSnapshotId: "context-reuse",
      },
      { id: "task-context-reuse", eventId: "event-created", now }
    )
    await createStoredAgentTask(task, root)
    readSnapshot.mockClear()

    await runAgentTaskUntilYield(task.id, dependencies(root))

    expect(readSnapshot).toHaveBeenCalledTimes(1)
  })

  it("still walks through the reading-canvas status", async () => {
    // Sharing the read must not remove the step; the user watches for it.
    const root = await createRoot()
    await seedContext(root, "context-status")
    const task = createAgentTask(
      {
        userInstruction: "生成一张海报",
        executionMode: "auto",
        contextSnapshotId: "context-status",
      },
      { id: "task-context-status", eventId: "event-created", now }
    )
    await createStoredAgentTask(task, root)

    const advanced = await runAgentTaskUntilYield(task.id, dependencies(root))

    expect(advanced.history.map((event) => event.status)).toContain("reading-canvas")
  })

  it("reads afresh on the next request", async () => {
    // A canvas the user changed between two runs has to be seen by the second
    // one; a cache that outlived the request would hide the change.
    const root = await createRoot()
    await seedContext(root, "context-fresh")
    const task = createAgentTask(
      {
        userInstruction: "生成一张海报",
        executionMode: "auto",
        contextSnapshotId: "context-fresh",
      },
      { id: "task-context-fresh", eventId: "event-created", now }
    )
    await createStoredAgentTask(task, root)

    await runAgentTaskUntilYield(task.id, dependencies(root))
    const afterFirst = readSnapshot.mock.calls.length
    await runAgentTaskUntilYield(task.id, dependencies(root))

    expect(readSnapshot.mock.calls.length).toBeGreaterThan(afterFirst)
  })

  it("reads for itself when a caller drives one tick at a time", async () => {
    // A caller that steps the task manually has no request-scoped cache. It
    // must still work — and it pays per tick, which is exactly why the cache
    // belongs to the loop rather than to the module.
    const root = await createRoot()
    await seedContext(root, "context-single")
    const task = createAgentTask(
      {
        userInstruction: "生成一张海报",
        executionMode: "auto",
        contextSnapshotId: "context-single",
      },
      { id: "task-context-single", eventId: "event-created", now }
    )
    await createStoredAgentTask(task, root)
    readSnapshot.mockClear()

    let advanced = await runAgentTaskTick(task.id, dependencies(root))
    for (let step = 0; step < 6 && advanced.status !== "executing"; step += 1) {
      advanced = await runAgentTaskTick(task.id, dependencies(root))
    }

    expect(advanced.status).toBe("executing")
    expect(readSnapshot.mock.calls.length).toBeGreaterThan(1)
  })

  it("surfaces a missing snapshot rather than swallowing it into the cache", async () => {
    const root = await createRoot()
    const task = createAgentTask(
      {
        userInstruction: "生成一张海报",
        executionMode: "auto",
        contextSnapshotId: "context-does-not-exist",
      },
      { id: "task-context-missing", eventId: "event-created", now }
    )
    await createStoredAgentTask(task, root)

    const advanced = await runAgentTaskUntilYield(task.id, dependencies(root))

    expect(advanced.status).toBe("failed")
  })
})
