import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { createAgentTask } from "../../../../../../lib/canvas-agent/task-machine"
import { createStoredAgentTask } from "../../../../../../lib/canvas-agent/task-store"
import { clearProviderConfig } from "../../../../../../lib/server/provider-config"

import { POST } from "./route"

let root = ""

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "asui-agent-run-route-"))
  process.env.ASUI_AGENT_ROOT_DIR = root
  process.env.NEXT_PUBLIC_CANVAS_AGENT_ENABLED = "true"
})

afterEach(async () => {
  delete process.env.ASUI_AGENT_ROOT_DIR
  delete process.env.NEXT_PUBLIC_CANVAS_AGENT_ENABLED
  clearProviderConfig()
  await rm(root, { recursive: true, force: true })
})

function request(body: unknown) {
  return new Request("http://localhost/api/agent/tasks/task-run/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

const context = { params: Promise.resolve({ taskId: "task-run" }) }

describe("/api/agent/tasks/[taskId]/run", () => {
  it("advances to a yield point with public model overrides only", async () => {
    await createStoredAgentTask(
      createAgentTask({ projectId: "project-a", userInstruction: "生成海报" }, { id: "task-run" })
    )
    const response = await POST(
      request({
        projectId: "project-a",
        conversationHistory: [
          { role: "user", content: "previous-private-message" },
        ],
        textModel: "reasoning-model",
        imageModel: "image-model",
      }),
      context
    )
    const payload = (await response.json()) as { task: { status: string } }
    const taskFile = await readFile(
      join(root, ".asui-agent/tasks/task-run.json"),
      "utf8"
    )

    expect(response.status).toBe(200)
    // One request now carries the whole preparatory run and stops where the
    // user or the browser owns the next move; a confirm-mode task stops at
    // the confirmation.
    expect(payload.task.status).toBe("awaiting-confirmation")
    expect(taskFile).not.toContain("reasoning-model")
    expect(taskFile).not.toContain("image-model")
    expect(taskFile).not.toContain("previous-private-message")
  })

  it("rejects browser-supplied credentials even when they are strings", async () => {
    const response = await POST(
      request({ imageCredentials: { apiKey: "browser-secret" } }),
      context
    )

    expect(response.status).toBe(400)
  })

  it("does not run a task through another project scope", async () => {
    const response = await POST(
      request({ projectId: "project-b" }),
      context
    )

    expect(response.status).toBe(404)
  })
})
