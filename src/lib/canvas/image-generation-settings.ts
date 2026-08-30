import { z } from "zod"

export const IMAGE_QUALITY_OPTIONS = ["low", "standard", "high"] as const
export const IMAGE_RESOLUTION_OPTIONS = ["1K", "2K", "4K"] as const
export const IMAGE_ASPECT_RATIO_OPTIONS = [
  "1:1",
  "1:2",
  "2:1",
  "9:16",
  "16:9",
  "3:4",
  "4:3",
  "3:2",
  "2:3",
  "5:4",
  "4:5",
  "21:9",
  "9:21",
] as const
export const IMAGE_COUNT_OPTIONS = [1, 2, 4] as const

export type ImageQuality = (typeof IMAGE_QUALITY_OPTIONS)[number]
export type ImageResolution = (typeof IMAGE_RESOLUTION_OPTIONS)[number]
export type ImageAspectRatio = (typeof IMAGE_ASPECT_RATIO_OPTIONS)[number]
export type ImageCount = (typeof IMAGE_COUNT_OPTIONS)[number]

export type ImageGenerationSettings = Readonly<{
  quality: ImageQuality
  resolution: ImageResolution
  aspectRatio: ImageAspectRatio
  count: ImageCount
}>

export const imageGenerationSettingsSchema = z.object({
  quality: z.enum(IMAGE_QUALITY_OPTIONS),
  resolution: z.enum(IMAGE_RESOLUTION_OPTIONS),
  aspectRatio: z.enum(IMAGE_ASPECT_RATIO_OPTIONS),
  count: z.union([z.literal(1), z.literal(2), z.literal(4)]),
})

export const DEFAULT_IMAGE_GENERATION_SETTINGS: ImageGenerationSettings = Object.freeze({
  quality: "standard",
  resolution: "1K",
  aspectRatio: "1:1",
  count: 1,
})

export function normalizeImageGenerationSettings(value: unknown): ImageGenerationSettings {
  const parsed = imageGenerationSettingsSchema.safeParse(value)
  return parsed.success ? parsed.data : DEFAULT_IMAGE_GENERATION_SETTINGS
}

const longEdgeByResolution: Record<ImageResolution, number> = {
  "1K": 1024,
  "2K": 2048,
  "4K": 4096,
}

export function imageDimensionsForSettings(settings: ImageGenerationSettings): Readonly<{ width: number; height: number }> {
  const [ratioWidth, ratioHeight] = settings.aspectRatio.split(":").map(Number)
  const longEdge = longEdgeByResolution[settings.resolution]
  if (ratioWidth >= ratioHeight) {
    return { width: longEdge, height: Math.round(longEdge * ratioHeight / ratioWidth) }
  }
  return { width: Math.round(longEdge * ratioWidth / ratioHeight), height: longEdge }
}
