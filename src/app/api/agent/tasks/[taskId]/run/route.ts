import { NextResponse } from "next/server"
import { z } from "zod"

import { isCanvasAgentEnabled } from "../../../../../../lib/canvas-agent/feature-flags"
import { runAgentTaskUntilYield } from "../../../../../../lib/canvas-agent/orchestrator"
import { AgentTaskNotFoundError } from "../../../../../../lib/canvas-agent/task-store"
import { getStoredAgentTask } from "../../../../../../lib/canvas-agent/task-store"
import { agentProjectIdSchema } from "../../../../../../lib/canvas-agent/task-schema"
import { resolveProviderConfig } from "../../../../../../lib/server/provider-config"
import { validateJsonSameOriginWrite } from "../../../../../../lib/server/request-security"

export const runtime = "nodejs"

type RouteContext = {
  params: Promise<{ taskId: string }>
}

const requestSchema = z.object({
  projectId: agentProjectIdSchema,
  conversationHistory: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(4_000),
      })
    )
    .max(12)
    .optional(),
  textModel: z.string().trim().min(1).max(512).optional(),
  imageModel: z.string().trim().min(1).max(512).optional(),
  videoModel: z.string().trim().min(1).max(512).optional(),
}).strict()

function unavailable() {
  return NextResponse.json({ error: "Not found" }, { status: 404 })
}

function actionableError(error: unknown, secrets: readonly string[]): string {
  const message = error instanceof Error ? error.message : ""
  if (message.includes("未配置完整")) return "文字 Provider 未配置完整，请检查地址、模型和服务端 Key"
  if (message.includes("请求超时")) return "文字模型请求超时，请检查网络和 Provider 地址"
  if (message.includes("请求失败")) {
    return secrets.filter(Boolean).reduce(
      (safeMessage, secret) => safeMessage.replaceAll(secret, "[REDACTED_SECRET]"),
      message,
    )
  }
  return "Agent 运行失败，请检查 Provider 配置、模型和网络"
}

function mediaProtocol(protocol: "openai-compatible" | "anthropic" | "vertex-project" | "vertex-express"):
  "openai-compatible" | "vertex-project" | "vertex-express" | undefined {
  return protocol === "anthropic" ? undefined : protocol
}

export async function POST(request: Request, context: RouteContext) {
  if (!isCanvasAgentEnabled()) {
    return unavailable()
  }
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected

  const textProvider = resolveProviderConfig("text")
  const imageProvider = resolveProviderConfig("image")
  const videoProvider = resolveProviderConfig("video")

  try {
    const { taskId } = await context.params
    const input = requestSchema.parse(await request.json())
    if (!(await getStoredAgentTask(taskId, undefined, input.projectId))) {
      throw new AgentTaskNotFoundError(taskId)
    }
    const task = await runAgentTaskUntilYield(taskId, {
      apiOrigin: new URL(request.url).origin,
      conversationHistory: input.conversationHistory,
      textCredentials: textProvider
        ? {
            protocol: textProvider.protocol,
            baseUrl: textProvider.baseUrl,
            apiKey: textProvider.secret,
            model: input.textModel ?? textProvider.model,
            ...(textProvider.projectId ? { projectId: textProvider.projectId } : {}),
            ...(textProvider.location ? { location: textProvider.location } : {}),
          }
        : undefined,
      imageCredentials: imageProvider
        ? {
            configured: Boolean(
              mediaProtocol(imageProvider.protocol) &&
                imageProvider.baseUrl &&
                imageProvider.secret
            ),
            model: input.imageModel ?? imageProvider.model,
          }
        : undefined,
      videoCredentials: videoProvider
        ? {
            videoModel: input.videoModel ?? videoProvider.model,
          }
        : undefined,
    })
    return NextResponse.json({ task })
  } catch (error) {
    if (error instanceof AgentTaskNotFoundError) {
      return unavailable()
    }
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return NextResponse.json({ error: "Invalid Agent run request" }, { status: 400 })
    }
    return NextResponse.json(
      {
        error: actionableError(error, [
          textProvider?.secret ?? "",
          imageProvider?.secret ?? "",
          videoProvider?.secret ?? "",
        ]),
      },
      { status: 500 }
    )
  }
}
