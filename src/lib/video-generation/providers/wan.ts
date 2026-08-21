import { sourceToModelImageUrl } from "./ark-seedance"
import type {
  VideoGenerationProvider,
  VideoGenerationRequest,
  VideoGenerationResult,
  VideoGenerationTask,
} from "@/lib/video-generation/types"
import { isWanHost } from "./provider-host"

const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))
const normalizeBaseUrl = (value: string) => value.trim().replace(/\/+$/, "")

function requiredConfig(request: VideoGenerationRequest) {
  const baseUrl = normalizeBaseUrl(request.videoBaseUrl ?? "")
  const apiKey = request.videoApiKey?.trim() ?? ""
  const model = request.videoModel?.trim() ?? ""
  if (!baseUrl || !apiKey || !isWanHost(baseUrl) || !/^wan2\.7-(?:t2v|i2v)-\d{4}-\d{2}-\d{2}$/i.test(model)) {
    throw new Error("缺少阿里 Wan 2.7 生成配置")
  }
  return { baseUrl, apiKey, model }
}

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null)
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function taskIdFrom(value: unknown): string | null {
  const record = recordOf(value)
  const output = recordOf(record?.output)
  const candidates = [output?.task_id, record?.task_id, output?.taskId, record?.taskId]
  return candidates.find((candidate): candidate is string => typeof candidate === "string" && candidate.length > 0) ?? null
}

function statusFrom(value: unknown): string {
  const record = recordOf(value)
  const output = recordOf(record?.output)
  const candidate = output?.task_status ?? output?.status ?? record?.task_status ?? record?.status
  return typeof candidate === "string" ? candidate.toLowerCase() : "running"
}

function videoUrlFrom(value: unknown): string | null {
  const record = recordOf(value)
  const output = recordOf(record?.output)
  const candidate = output?.video_url ?? record?.video_url
  return typeof candidate === "string" && /^https?:\/\//.test(candidate) ? candidate : null
}

async function createTask(request: VideoGenerationRequest): Promise<VideoGenerationTask> {
  const { baseUrl, apiKey, model } = requiredConfig(request)
  const prompt = request.prompt?.trim()
  if (!prompt) throw new Error("视频生成提示词不能为空")
  const input: Record<string, unknown> = { prompt }
  const imageToVideo = /-i2v-/i.test(model)
  if (imageToVideo) {
    if (!request.sourceImageSrc) throw new Error("Wan 2.7 图生视频需要首帧图片")
    input.media = [{ type: "first_frame", url: await sourceToModelImageUrl(request.sourceImageSrc) }]
  }
  const parameters: Record<string, unknown> = {}
  if (request.durationSeconds !== undefined) parameters.duration = Math.min(15, Math.max(1, Math.round(request.durationSeconds)))
  if (request.resolution) {
    parameters.resolution = request.resolution.toLowerCase().includes("1080") || request.resolution.toLowerCase() === "4k" ? "1080P" : "720P"
  }
  if (!imageToVideo) parameters.ratio = "16:9"

  const response = await fetch(`${baseUrl}/services/aigc/video-generation/video-synthesis`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-DashScope-Async": "enable",
    },
    body: JSON.stringify({ model, input, parameters }),
  })
  const payload = await readJson(response)
  if (!response.ok) throw new Error(`阿里 Wan 视频任务创建失败：HTTP ${response.status}`)
  const taskId = taskIdFrom(payload)
  if (!taskId) throw new Error("阿里 Wan 视频任务创建成功，但没有返回 task id")
  return { taskId, status: "created" }
}

async function pollTask(request: VideoGenerationRequest & { taskId: string }): Promise<VideoGenerationResult | VideoGenerationTask> {
  const { baseUrl, apiKey } = requiredConfig(request)
  const taskId = request.taskId.trim()
  if (!taskId) throw new Error("阿里 Wan 视频任务 ID 无效")
  const response = await fetch(`${baseUrl}/tasks/${encodeURIComponent(taskId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
  })
  const payload = await readJson(response)
  if (!response.ok) throw new Error(`阿里 Wan 视频任务查询失败：HTTP ${response.status}`)
  const status = statusFrom(payload)
  if (["failed", "canceled", "cancelled", "error"].includes(status)) throw new Error("阿里 Wan 视频任务失败")
  const src = videoUrlFrom(payload)
  if (src) return { src, taskId, status: "succeeded", durationSeconds: request.durationSeconds, resolution: request.resolution }
  if (["succeeded", "success", "completed"].includes(status)) throw new Error("阿里 Wan 视频任务完成，但没有返回视频地址")
  return { taskId, status, statusText: "阿里 Wan 生成中" }
}

export const wanVideoProvider: VideoGenerationProvider = {
  id: "dashscope-wan",
  label: "阿里 Wan",
  supports: {
    textToVideo: true,
    imageToVideo: true,
    referenceImages: false,
    referenceVideos: false,
    asyncTasks: true,
    duration: true,
    resolution: true,
  },
  canHandle: (request) => isWanHost(request.videoBaseUrl),
  createTask,
  pollTask,
  generate: async (request) => {
    const task = await createTask(request)
    for (let attempt = 0; attempt < 80; attempt += 1) {
      await sleep(attempt < 3 ? 1500 : 3000)
      const result = await pollTask({ ...request, taskId: task.taskId })
      if ("src" in result) return result
    }
    throw new Error(`阿里 Wan 视频生成超时，任务 ID：${task.taskId}`)
  },
}
