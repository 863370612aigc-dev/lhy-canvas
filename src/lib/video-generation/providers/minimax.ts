import { sourceToModelImageUrl } from "./ark-seedance"
import type {
  VideoGenerationProvider,
  VideoGenerationRequest,
  VideoGenerationResult,
  VideoGenerationTask,
} from "@/lib/video-generation/types"
import { isMiniMaxHost } from "./provider-host"

const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))
const normalizeBaseUrl = (value: string) => value.trim().replace(/\/+$/, "")

function requiredConfig(request: VideoGenerationRequest) {
  const baseUrl = normalizeBaseUrl(request.videoBaseUrl ?? "")
  const apiKey = request.videoApiKey?.trim() ?? ""
  const model = request.videoModel?.trim() ?? ""
  if (!baseUrl || !apiKey || !isMiniMaxHost(baseUrl) || !/^MiniMax-Hailuo-(?:02|2\.3(?:-Fast)?)$/i.test(model)) {
    throw new Error("缺少 MiniMax Hailuo 生成配置")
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
  const candidates = [record?.task_id, record?.taskId, record?.id]
  return candidates.find((candidate): candidate is string => typeof candidate === "string" && candidate.length > 0) ?? null
}

function statusFrom(value: unknown): string {
  const record = recordOf(value)
  const candidate = record?.status ?? record?.state
  return typeof candidate === "string" ? candidate.toLowerCase() : "processing"
}

function fileIdFrom(value: unknown): string | null {
  const record = recordOf(value)
  const candidate = record?.file_id ?? record?.fileId
  return typeof candidate === "string" && candidate.length > 0 ? candidate : null
}

function downloadUrlFrom(value: unknown): string | null {
  const record = recordOf(value)
  const file = recordOf(record?.file)
  const candidate = file?.download_url ?? record?.download_url
  return typeof candidate === "string" && /^https?:\/\//.test(candidate) ? candidate : null
}

async function createTask(request: VideoGenerationRequest): Promise<VideoGenerationTask> {
  const { baseUrl, apiKey, model } = requiredConfig(request)
  const prompt = request.prompt?.trim()
  if (!prompt) throw new Error("视频生成提示词不能为空")
  const body: Record<string, unknown> = {
    model,
    prompt,
  }
  const resolution = request.resolution?.toLowerCase().includes("1080") || request.resolution?.toLowerCase() === "4k" ? "1080P" : "768P"
  body.resolution = resolution
  body.duration = resolution === "1080P" ? 6 : Number(request.durationSeconds) > 8 ? 10 : 6
  if (request.sourceImageSrc) {
    body.first_frame_image = await sourceToModelImageUrl(request.sourceImageSrc)
  }

  const response = await fetch(`${baseUrl}/video_generation`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const payload = await readJson(response)
  if (!response.ok) throw new Error(`MiniMax 视频任务创建失败：HTTP ${response.status}`)
  const taskId = taskIdFrom(payload)
  if (!taskId) throw new Error("MiniMax 视频任务创建成功，但没有返回 task id")
  return { taskId, status: "created" }
}

async function pollTask(request: VideoGenerationRequest & { taskId: string }): Promise<VideoGenerationResult | VideoGenerationTask> {
  const { baseUrl, apiKey } = requiredConfig(request)
  const taskId = request.taskId.trim()
  if (!taskId) throw new Error("MiniMax 视频任务 ID 无效")
  const queryResponse = await fetch(`${baseUrl}/query/video_generation?task_id=${encodeURIComponent(taskId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
  })
  const queryPayload = await readJson(queryResponse)
  if (!queryResponse.ok) throw new Error(`MiniMax 视频任务查询失败：HTTP ${queryResponse.status}`)
  const status = statusFrom(queryPayload)
  if (["failed", "fail", "error"].includes(status)) throw new Error("MiniMax 视频任务失败")
  if (!["success", "succeeded", "completed"].includes(status)) {
    return { taskId, status, statusText: "MiniMax Hailuo 生成中" }
  }

  const fileId = fileIdFrom(queryPayload)
  if (!fileId) throw new Error("MiniMax 视频任务完成，但没有返回 file id")
  const retrieveResponse = await fetch(`${baseUrl}/files/retrieve?file_id=${encodeURIComponent(fileId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
  })
  const retrievePayload = await readJson(retrieveResponse)
  if (!retrieveResponse.ok) throw new Error(`MiniMax 视频文件查询失败：HTTP ${retrieveResponse.status}`)
  const src = downloadUrlFrom(retrievePayload)
  if (!src) throw new Error("MiniMax 视频文件查询成功，但没有返回下载地址")
  return { src, taskId, status: "succeeded", durationSeconds: request.durationSeconds, resolution: request.resolution }
}

export const minimaxVideoProvider: VideoGenerationProvider = {
  id: "minimax",
  label: "MiniMax Hailuo",
  supports: {
    textToVideo: true,
    imageToVideo: true,
    referenceImages: false,
    referenceVideos: false,
    asyncTasks: true,
    duration: true,
    resolution: true,
  },
  canHandle: (request) => isMiniMaxHost(request.videoBaseUrl),
  createTask,
  pollTask,
  generate: async (request) => {
    const task = await createTask(request)
    for (let attempt = 0; attempt < 80; attempt += 1) {
      await sleep(attempt < 3 ? 1500 : 3000)
      const result = await pollTask({ ...request, taskId: task.taskId })
      if ("src" in result) return result
    }
    throw new Error(`MiniMax 视频生成超时，任务 ID：${task.taskId}`)
  },
}
