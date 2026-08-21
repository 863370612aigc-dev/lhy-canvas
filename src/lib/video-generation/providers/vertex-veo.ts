import type { VideoGenerationProvider, VideoGenerationRequest, VideoGenerationResult, VideoGenerationTask } from "@/lib/video-generation/types"
import { sourceToModelImageUrl } from "./ark-seedance"
import { isVertexHost } from "./provider-host"

const normalizeBaseUrl = (value: string) => value.replace(/\/+$/, "")
const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))
const VEO_DURATIONS = [4, 6, 8] as const

function normalizedVeoDuration(value: unknown) {
  const requested = Number(value) || 8
  return VEO_DURATIONS.reduce((nearest, candidate) =>
    Math.abs(candidate - requested) < Math.abs(nearest - requested) ? candidate : nearest
  )
}

function normalizedVeoResolution(value: unknown) {
  const requested = typeof value === "string" ? value.toLowerCase() : ""
  return requested.includes("1080") || requested === "4k" ? "1080p" : "720p"
}

function requiredConfig(request: VideoGenerationRequest) {
  const baseUrl = normalizeBaseUrl(request.videoBaseUrl?.trim() ?? "")
  const apiKey = request.videoApiKey?.trim() ?? ""
  const model = request.videoModel?.trim().replace(/^google\//, "") ?? ""
  if (!baseUrl || !apiKey || !isVertexHost(baseUrl) || !/^veo-[a-z0-9.-]+$/i.test(model)) throw new Error("缺少 Vertex Veo 生成配置")
  return { baseUrl, apiKey, model }
}

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null)
}

function operationName(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || !("name" in payload)) return null
  const name = payload.name
  return typeof name === "string" && name.includes("/operations/") ? name : null
}

function operationStatus(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "running"
  if ("error" in payload && payload.error) return "failed"
  return "done" in payload && payload.done === true ? "succeeded" : "running"
}

function findVideo(value: unknown): string | null {
  if (!value || typeof value !== "object") return null
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findVideo(item)
      if (found) return found
    }
    return null
  }
  const record = value as Record<string, unknown>
  const bytes = record.bytesBase64Encoded ?? record.bytes_base64_encoded
  if (typeof bytes === "string" && bytes.length > 0) return `data:video/mp4;base64,${bytes}`
  for (const key of ["uri", "videoUri", "video_url", "url", "src"]) {
    const candidate = record[key]
    if (typeof candidate === "string" && /^https?:\/\//.test(candidate)) return candidate
  }
  for (const nested of Object.values(record)) {
    const found = findVideo(nested)
    if (found) return found
  }
  return null
}

async function createTask(request: VideoGenerationRequest): Promise<VideoGenerationTask> {
  const { baseUrl, apiKey, model } = requiredConfig(request)
  const prompt = request.prompt?.trim()
  if (!prompt) throw new Error("视频生成提示词不能为空")
  const instance: Record<string, unknown> = { prompt }
  if (request.sourceImageSrc) {
    const source = await sourceToModelImageUrl(request.sourceImageSrc)
    const dataUrl = /^data:([^;,]+);base64,([\s\S]+)$/.exec(source)
    instance.image = dataUrl
      ? { mimeType: dataUrl[1], bytesBase64Encoded: dataUrl[2] }
      : { mimeType: "image/jpeg", uri: source }
  }
  const response = await fetch(`${baseUrl}/v1/publishers/google/models/${encodeURIComponent(model)}:predictLongRunning`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      instances: [instance],
      parameters: {
        durationSeconds: normalizedVeoDuration(request.durationSeconds),
        resolution: normalizedVeoResolution(request.resolution),
        sampleCount: 1,
      },
    }),
  })
  const payload = await readJson(response)
  if (!response.ok) throw new Error(`Vertex Veo 任务创建失败：HTTP ${response.status}`)
  const taskId = operationName(payload)
  if (!taskId) throw new Error("Vertex Veo 未返回任务 ID")
  return { taskId, status: "created", raw: payload }
}

async function pollTask(request: VideoGenerationRequest & { taskId: string }): Promise<VideoGenerationResult | VideoGenerationTask> {
  const { baseUrl, apiKey } = requiredConfig(request)
  if (!/^[A-Za-z0-9._~/-]+$/.test(request.taskId) || !request.taskId.includes("/operations/")) throw new Error("Vertex Veo 任务 ID 无效")
  const taskPath = request.taskId.replace(/^\/+|^v1\//g, "")
  const response = await fetch(`${baseUrl}/v1/${taskPath}`, { headers: { "x-goog-api-key": apiKey }, cache: "no-store" })
  const payload = await readJson(response)
  if (!response.ok) throw new Error(`Vertex Veo 任务查询失败：HTTP ${response.status}`)
  const status = operationStatus(payload)
  if (status === "failed") throw new Error("Vertex Veo 任务失败")
  const src = findVideo(payload)
  if (src) return { src, taskId: request.taskId, status: "succeeded", durationSeconds: request.durationSeconds, resolution: request.resolution, raw: payload }
  if (status === "succeeded") throw new Error("Vertex Veo 任务已完成，但没有返回可读视频")
  return { taskId: request.taskId, status: "running", statusText: "Vertex Veo 生成中", raw: payload }
}

export const vertexVeoProvider: VideoGenerationProvider = {
  id: "vertex-veo",
  label: "Google Vertex Veo",
  supports: { textToVideo: true, imageToVideo: true, referenceImages: false, referenceVideos: false, asyncTasks: true, duration: true, resolution: true },
  canHandle: (request) => isVertexHost(request.videoBaseUrl),
  createTask,
  pollTask,
  generate: async (request) => {
    const task = await createTask(request)
    for (let attempt = 0; attempt < 80; attempt += 1) {
      await sleep(attempt < 3 ? 1500 : 3000)
      const result = await pollTask({ ...request, taskId: task.taskId })
      if ("src" in result) return result
    }
    throw new Error(`Vertex Veo 生成超时，任务 ID：${task.taskId}`)
  },
}
