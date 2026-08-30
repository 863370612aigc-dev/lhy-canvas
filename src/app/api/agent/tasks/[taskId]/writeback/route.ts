import { NextResponse } from "next/server"
import { z } from "zod"

import { agentCanvasCommandAcknowledgementSchema } from "../../../../../../lib/canvas-agent/canvas-commands/schema"
import { isCanvasAgentEnabled } from "../../../../../../lib/canvas-agent/feature-flags"
import {
  acknowledgeAgentCanvasWriteback,
  InvalidAgentCanvasAcknowledgementError,
} from "../../../../../../lib/canvas-agent/task-operations"
import { AgentTaskNotFoundError } from "../../../../../../lib/canvas-agent/task-store"
import { agentProjectIdSchema } from "../../../../../../lib/canvas-agent/task-schema"
import { validateJsonSameOriginWrite } from "@/lib/server/request-security"

export const runtime = "nodejs"

type RouteContext = {
  params: Promise<{ taskId: string }>
}

function unavailable() {
  return NextResponse.json({ error: "Not found" }, { status: 404 })
}

const requestSchema = z.object({ projectId: agentProjectIdSchema }).passthrough()

export async function POST(request: Request, context: RouteContext) {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected

  if (!isCanvasAgentEnabled()) {
    return unavailable()
  }

  try {
    const { taskId } = await context.params
    const input = requestSchema.parse(await request.json())
    const { projectId, ...acknowledgementInput } = input
    const acknowledgement = agentCanvasCommandAcknowledgementSchema.parse(acknowledgementInput)
    return NextResponse.json({
      task: await acknowledgeAgentCanvasWriteback(taskId, acknowledgement, { projectId }),
    })
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return NextResponse.json({ error: "Invalid Agent task scope" }, { status: 400 })
    }
    if (error instanceof AgentTaskNotFoundError) {
      return unavailable()
    }
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to acknowledge Agent canvas writeback",
      },
      {
        status:
          error instanceof InvalidAgentCanvasAcknowledgementError ? 409 : 400,
      }
    )
  }
}
