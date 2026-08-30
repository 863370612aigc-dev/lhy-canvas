import { resolveVideoGenerationProvider } from "@/lib/video-generation/providers"
import { persistVideoGenerationResult } from "@/lib/video-generation/persist-result"
import { z } from "zod"
import type {
  VideoGenerationRequest,
  VideoGenerationResult,
  VideoGenerationTask,
} from "@/lib/video-generation/types"
import { resolveProviderConfig, type ProviderConfig } from "@/lib/server/provider-config"
import { validateJsonSameOriginWrite } from "@/lib/server/request-security"
import { createUsageRecord } from "@/lib/canvas/usage-record"
import { appendUsageRecord } from "@/lib/server/usage-ledger"

export const runtime = "nodejs"
const MAX_TASK_BINDINGS = 1_000
const videoTaskBindings = new Map<string, ProviderConfig>()

const videoGenerationRequestSchema = z.object({
  action: z.enum(["create", "poll", "generate"]).optional(),
  videoModel: z.string().trim().min(1).max(512).optional(),
  taskId: z.string().trim().min(1).max(2_048).optional(),
  prompt: z.string().max(50_000).optional(),
  sourceImageSrc: z.string().max(25_000_000).optional(),
  referenceAssets: z.array(z.object({
    src: z.string().max(25_000_000),
    name: z.string().max(512).optional(),
    mediaType: z.enum(["image", "video"]).optional(),
    mimeType: z.string().max(256).optional(),
  }).strict()).max(20).optional(),
  durationSeconds: z.number().finite().min(1).max(60).optional(),
  resolution: z.string().trim().min(1).max(64).optional(),
}).strict().superRefine((input, context) => {
  if ((input.action ?? "generate") !== "poll" && !input.prompt?.trim()) {
    context.addIssue({ code: "custom", path: ["prompt"], message: "生成提示词不能为空" })
  }
})

function publicProviderString(value: unknown, secret: string, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined
  const normalized = value.trim()
  if (!normalized || normalized.length > maxLength) throw new Error("Provider response field is invalid")
  const protectedValue = secret.trim()
  const encodedSecret = protectedValue ? encodeURIComponent(protectedValue).toLowerCase() : ""
  const decodedValues = [normalized]
  for (let pass = 0; pass < normalized.length; pass += 1) {
    try {
      const decoded = decodeURIComponent(decodedValues[decodedValues.length - 1])
      if (decoded === decodedValues[decodedValues.length - 1]) break
      decodedValues.push(decoded)
    } catch {
      break
    }
  }
  if (protectedValue && (
    decodedValues.some((candidate) => candidate.includes(protectedValue)) ||
    (encodedSecret && normalized.toLowerCase().includes(encodedSecret))
  )) {
    throw new Error("Provider response contained a protected value")
  }
  return normalized
}

function rememberVideoTask(taskId: string, config: ProviderConfig) {
  if (videoTaskBindings.size >= MAX_TASK_BINDINGS) {
    const oldest = videoTaskBindings.keys().next().value
    if (oldest) videoTaskBindings.delete(oldest)
  }
  videoTaskBindings.set(taskId, { ...config })
}

function toPublicTask(task: VideoGenerationTask, secret: string) {
  const taskId = publicProviderString(task.taskId, secret, 2_048)
  if (!taskId) throw new Error("Provider response has no public task id")
  return {
    taskId,
    status: publicProviderString(task.status, secret, 64),
    statusText: publicProviderString(task.statusText, secret, 512),
  }
}

function toPublicVideo(video: VideoGenerationResult, secret: string) {
  const src = publicProviderString(video.src, secret, 2_000_000)
  if (!src) throw new Error("Provider response has no public video source")
  return {
    src,
    taskId: publicProviderString(video.taskId, secret, 2_048),
    status: publicProviderString(video.status, secret, 64),
    durationSeconds: typeof video.durationSeconds === "number" && Number.isFinite(video.durationSeconds) ? video.durationSeconds : undefined,
    resolution: publicProviderString(video.resolution, secret, 64),
  }
}

export async function POST(request: Request) {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected
  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return Response.json({ error: "请求格式不正确" }, { status: 400 })
  }
  const parsed = videoGenerationRequestSchema.safeParse(raw)
  if (!parsed.success) {
    return Response.json({ error: "视频生成请求不正确" }, { status: 400 })
  }
  const input = parsed.data
  const action = input.action ?? "generate"
  // Captured as the request resolves them, so the failure path can name the
  // same model and provider the success path would have. Logging the browser's
  // raw input instead files every failure on a server-configured model under
  // "unknown", which splits that model's row in the usage table in two.
  let billedModel = input.videoModel
  let billedProvider: string | undefined
  try {
    const serverConfig = action === "poll" && input.taskId
      ? videoTaskBindings.get(input.taskId) ?? resolveProviderConfig("video")
      : resolveProviderConfig("video")
    const body: VideoGenerationRequest = {
      ...input,
      videoBaseUrl: serverConfig?.baseUrl,
      videoApiKey: serverConfig?.secret,
      videoModel: action === "poll" ? serverConfig?.model : input.videoModel?.trim() || serverConfig?.model,
    }
    const provider = resolveVideoGenerationProvider(body)
    billedModel = body.videoModel
    billedProvider = provider.id

    if (action === "create") {
      if (!provider.createTask) {
        throw new Error(`${provider.label} 暂不支持异步视频任务创建`)
      }
      const task = await provider.createTask(body)
      const publicTask = toPublicTask(task, serverConfig?.secret ?? "")
      if (serverConfig) rememberVideoTask(publicTask.taskId, serverConfig)
      // The charge lands when the job is accepted, not when it is collected,
      // so `poll` never writes a record of its own.
      await appendUsageRecord(
        createUsageRecord({
          modality: "video",
          outcome: "succeeded",
          model: body.videoModel,
          provider: provider.id,
          quantity: input.durationSeconds,
          detail: input.resolution,
        })
      )
      return Response.json({
        task: publicTask,
        provider: {
          id: provider.id,
          label: provider.label,
          supports: provider.supports,
        },
      })
    }

    if (action === "poll") {
      if (!body.taskId) {
        throw new Error("缺少视频任务 ID")
      }
      if (!provider.pollTask) {
        throw new Error(`${provider.label} 暂不支持异步视频任务查询`)
      }
      const result = await provider.pollTask({ ...body, taskId: body.taskId })
      const persistedResult =
        "src" in result
          ? await persistVideoGenerationResult(result)
          : result
      if ("src" in persistedResult) videoTaskBindings.delete(body.taskId)
      return Response.json({
        video: "src" in persistedResult ? toPublicVideo(persistedResult, serverConfig?.secret ?? "") : undefined,
        task: "src" in persistedResult ? undefined : toPublicTask(persistedResult, serverConfig?.secret ?? ""),
        provider: {
          id: provider.id,
          label: provider.label,
          supports: provider.supports,
        },
      })
    }

    const video = await persistVideoGenerationResult(
      await provider.generate(body)
    )
    // Recorded only once the response is known to be shippable: `toPublicVideo`
    // throws on a provider payload that leaked the key, and that throw lands in
    // the catch below, which would file a second, contradictory line for the
    // same generation.
    const publicVideo = toPublicVideo(video, serverConfig?.secret ?? "")
    await appendUsageRecord(
      createUsageRecord({
        modality: "video",
        outcome: "succeeded",
        model: body.videoModel,
        provider: provider.id,
        quantity: video.durationSeconds ?? input.durationSeconds,
        detail: video.resolution ?? input.resolution,
      })
    )
    return Response.json({
      video: publicVideo,
      provider: {
        id: provider.id,
        label: provider.label,
        supports: provider.supports,
      },
    })
  } catch (error) {
    if (action !== "poll") {
      // Reaching the provider and being turned away is still often billed;
      // a poll that fails is a second look at one job, not a second job.
      await appendUsageRecord(
        createUsageRecord({
          modality: "video",
          outcome: "failed",
          model: billedModel,
          ...(billedProvider ? { provider: billedProvider } : {}),
          quantity: input.durationSeconds,
          detail: input.resolution,
        })
      )
    }
    console.warn("[asui-video-generate] request failed", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    })
    return Response.json(
      {
        error: "视频生成失败，请检查服务配置、模型名称和网络后重试",
      },
      { status: 500 }
    )
  }
}
