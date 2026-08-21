import type { VideoGenerationProvider, VideoGenerationRequest } from "@/lib/video-generation/types"

type UnavailableProviderOptions = Readonly<{
  id: string
  label: string
  matches: (request: VideoGenerationRequest) => boolean
  message: string
}>

function createUnavailableProvider({ id, label, matches, message }: UnavailableProviderOptions): VideoGenerationProvider {
  return {
    id,
    label,
    supports: {
      textToVideo: false,
      imageToVideo: false,
      referenceImages: false,
      referenceVideos: false,
      asyncTasks: false,
      duration: false,
      resolution: false,
    },
    canHandle: matches,
    generate: async () => {
      throw new Error(message)
    },
  }
}

export const klingVideoProvider = createUnavailableProvider({
  id: "kling",
  label: "Kling（需单独连接）",
  matches: (request) => /kling/i.test(request.videoBaseUrl ?? "") || /^kling/i.test(request.videoModel ?? ""),
  message: "Kling 需要单独连接；官方协议未确认，当前不可用",
})

export const unavailableVideoProvider = createUnavailableProvider({
  id: "unavailable",
  label: "未识别的视频厂商",
  matches: () => false,
  message: "无法确认视频厂商；请先选择一个独立连接并配置对应模型",
})
