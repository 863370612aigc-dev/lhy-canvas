import { NextResponse } from "next/server"
import { z } from "zod"

import { isCanvasAgentEnabled } from "../../../../../lib/canvas-agent/feature-flags"
import { getStoredAgentTask } from "../../../../../lib/canvas-agent/task-store"
import { agentProjectIdSchema } from "../../../../../lib/canvas-agent/task-schema"

export const runtime = "nodejs"

type RouteContext = {
  params: Promise<{ taskId: string }>
}

function unavailable() {
  return NextResponse.json({ error: "Not found" }, { status: 404 })
}

export async function GET(_request: Request, context: RouteContext) {
  if (!isCanvasAgentEnabled()) {
    return unavailable()
  }

  try {
    const { taskId } = await context.params
    const projectId = agentProjectIdSchema.parse(
      new URL(_request.url).searchParams.get("projectId")
    )
    const stored = await getStoredAgentTask(taskId, undefined, projectId)
    return stored ? NextResponse.json(stored) : unavailable()
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid project id" }, { status: 400 })
    }
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to read Agent task",
      },
      { status: 400 }
    )
  }
}
