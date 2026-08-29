/**
 * What a model can actually do inside its slot.
 *
 * `ModelModality` in `model-catalog.ts` answers which slot a model belongs to
 * (text / image / video). It does not say whether an image model accepts
 * reference images, or whether a video model accepts a first frame. The app
 * sends references either way, so a model that cannot use them silently drops
 * them and the user pays for output unrelated to the input they attached —
 * most visibly in the storyboard chain, where every video is driven by its
 * shot's image.
 *
 * Capabilities come from a curated table plus manual overrides. Nothing is
 * inferred from a model name: guessing a capability is worse than not knowing
 * one, because it reads as a promise that references took effect.
 *
 * Entries key on the model *family*, since Vertex ships the same family under
 * several suffixes (`-001`, `-preview`) and which is current changes.
 *
 * Sources for the shipped entries:
 * - Veo 3.1: image-to-video and up to three subject reference images; style
 *   references are not supported (use Veo 2 for those).
 *   https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/veo/3-1-generate
 *   https://docs.cloud.google.com/vertex-ai/generative-ai/docs/video/use-reference-images-to-guide-video-generation
 * - Gemini 3 Pro Image: multi-turn editing with up to 14 reference inputs.
 *   https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/3-pro-image
 * - Gemini image families (3.1 Flash Image, 3.1 Flash-Lite Image, 2.5 Flash
 *   Image) are image generation and editing models.
 *   https://docs.cloud.google.com/vertex-ai/generative-ai/docs/multimodal/image-generation
 */

export type ModelCapability =
  | "text-to-image"
  | "image-editing"
  | "text-to-video"
  | "image-to-video"
  | "subject-reference"
  | "style-reference"

export type ModelCapabilityRecord = {
  readonly capabilities: readonly ModelCapability[]
  /** Upper bound the provider documents; omitted when there is no stated cap. */
  readonly maxReferenceImages?: number
}

export type ModelCapabilityInfo = ModelCapabilityRecord & {
  readonly source: "catalog" | "manual" | "unknown"
}

export type ModelCapabilityOverrides = Readonly<Record<string, ModelCapabilityRecord>>

type CatalogEntry = ModelCapabilityRecord & { readonly match: RegExp }

const CATALOG: readonly CatalogEntry[] = [
  {
    match: /^veo-3\.1/,
    capabilities: ["text-to-video", "image-to-video", "subject-reference"],
    maxReferenceImages: 3,
  },
  {
    match: /^veo-3\.0|^veo-3-/,
    capabilities: ["text-to-video", "image-to-video"],
  },
  {
    match: /^veo-2/,
    capabilities: ["text-to-video", "image-to-video", "subject-reference", "style-reference"],
  },
  {
    match: /^gemini-3-pro-image/,
    capabilities: ["text-to-image", "image-editing"],
    maxReferenceImages: 14,
  },
  {
    match: /^gemini-[\d.]+-flash(-lite)?-image/,
    capabilities: ["text-to-image", "image-editing"],
  },
]

/** Capabilities that let a slot make use of attached reference images. */
const REFERENCE_CAPABILITIES: Record<"image" | "video", readonly ModelCapability[]> = {
  image: ["image-editing", "subject-reference", "style-reference"],
  video: ["image-to-video", "subject-reference", "style-reference"],
}

function normalize(modelId: string) {
  // Strip a vendor prefix such as "google/" before matching the family.
  return modelId.trim().toLowerCase().replace(/^[^/]+\//, "")
}

export function resolveModelCapabilities(
  modelId: string,
  overrides?: ModelCapabilityOverrides
): ModelCapabilityInfo {
  const override = overrides?.[modelId.trim()]
  if (override) return { ...override, source: "manual" }

  const normalized = normalize(modelId)
  const entry = CATALOG.find((candidate) => candidate.match.test(normalized))
  if (entry) {
    const { match, ...record } = entry
    void match
    return { ...record, source: "catalog" }
  }

  return { capabilities: [], source: "unknown" }
}

export type ReferenceUsageCheck = {
  /** True only when the model is known to accept the attached references. */
  readonly willUseReferences: boolean
  /** True when capabilities are unknown, so neither claim can be made. */
  readonly unknown: boolean
  readonly warning?: string
}

export function checkReferenceUsage(input: {
  modelId: string
  slot: "image" | "video"
  referenceCount: number
  overrides?: ModelCapabilityOverrides
}): ReferenceUsageCheck {
  if (input.referenceCount <= 0) {
    return { willUseReferences: false, unknown: false }
  }

  const info = resolveModelCapabilities(input.modelId, input.overrides)

  if (info.source === "unknown") {
    return {
      willUseReferences: false,
      unknown: true,
      warning: "无法确认该模型是否支持参考图；若生成结果与参考图无关，请在模型目录中标注其能力",
    }
  }

  const accepts = REFERENCE_CAPABILITIES[input.slot].some((capability) =>
    info.capabilities.includes(capability)
  )
  if (!accepts) {
    return {
      willUseReferences: false,
      unknown: false,
      warning: `该模型不支持参考图，已连接的 ${input.referenceCount} 张会被忽略；请改用支持参考图的模型`,
    }
  }

  if (
    typeof info.maxReferenceImages === "number" &&
    input.referenceCount > info.maxReferenceImages
  ) {
    return {
      willUseReferences: true,
      unknown: false,
      warning: `该模型最多接受 ${info.maxReferenceImages} 张参考图，多出的 ${
        input.referenceCount - info.maxReferenceImages
      } 张会被忽略`,
    }
  }

  return { willUseReferences: true, unknown: false }
}
