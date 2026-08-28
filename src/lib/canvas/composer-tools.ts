/**
 * The chip row above a generation composer's prompt.
 *
 * These are the three ways a user narrows a generation before writing a word:
 * attach material (参考), point at part of the current result (标记), or pin the
 * look (风格). They sit above the prompt because they change what the prompt is
 * about, not how it is worded.
 *
 * A chip is disabled — never hidden — when it cannot do anything here: the
 * model cannot honour it, the node has no result to mark on, or the feature is
 * not built yet. Hiding would make the row change shape on every model switch
 * and leave the user guessing whether the feature exists at all; a disabled
 * chip carries the reason instead. That mirrors `checkReferenceUsage`, which
 * warns rather than blocks once a generation is already set up.
 */

import {
  resolveModelCapabilities,
  type ModelCapabilityOverrides,
} from "@/lib/canvas/model-capabilities"

export type ComposerToolId = "reference" | "annotate" | "style"

export type ComposerTool = {
  readonly id: ComposerToolId
  readonly label: string
  readonly description: string
  readonly available: boolean
  /** Why the chip is off, shown in its tooltip. */
  readonly reason?: string
}

export const COMPOSER_TOOL_NO_RESULT_REASON = "先生成一张结果，再在上面做标记"
export const COMPOSER_TOOL_NO_EDIT_REASON = "该模型不支持在已有结果上局部修改"
export const COMPOSER_TOOL_NO_VIDEO_MARK_REASON = "视频节点不支持在画面上标记"
export const COMPOSER_TOOL_UNKNOWN_MODEL_REASON = "未登记该模型的能力，先在模型目录中标注"
export const COMPOSER_TOOL_COMING_SOON_REASON = "即将上线"

function annotateReason(input: {
  slot: "image" | "video"
  hasResult: boolean
  overrides?: ModelCapabilityOverrides
  modelId: string
}): string | undefined {
  if (input.slot === "video") return COMPOSER_TOOL_NO_VIDEO_MARK_REASON
  if (!input.hasResult) return COMPOSER_TOOL_NO_RESULT_REASON
  const info = resolveModelCapabilities(input.modelId, input.overrides)
  if (info.source === "unknown") return COMPOSER_TOOL_UNKNOWN_MODEL_REASON
  return info.capabilities.includes("image-editing") ? undefined : COMPOSER_TOOL_NO_EDIT_REASON
}

export function buildComposerTools(input: {
  readonly slot: "image" | "video"
  readonly modelId: string
  /** True when the node already holds a generated result to mark on. */
  readonly hasResult: boolean
  readonly overrides?: ModelCapabilityOverrides
}): ComposerTool[] {
  const markReason = annotateReason(input)

  return [
    {
      id: "reference",
      label: "参考",
      description: "附加图片或视频素材",
      available: true,
    },
    {
      id: "annotate",
      label: "标记",
      description: "在结果上圈出要改的地方",
      available: !markReason,
      ...(markReason ? { reason: markReason } : {}),
    },
    // Style pinning needs a reference role the generation request does not carry
    // yet. The chip stays listed so the row keeps its shape once it lands.
    {
      id: "style",
      label: "风格",
      description: "用一张参考锁定画面风格",
      available: false,
      reason: COMPOSER_TOOL_COMING_SOON_REASON,
    },
  ]
}
