/**
 * tldraw 的 shape.meta 类型。就地声明而非从 @tldraw/utils 导入：
 * 该包只是 tldraw 的传递依赖，直接依赖它会在 npm 扁平安装下装出第二份副本
 * （顶层 5.3.x，tldraw 内部 5.1.x）。结构化类型保证这里与 tldraw 的 meta 兼容。
 */
type JsonValue = boolean | null | string | number | JsonValue[] | JsonObject
interface JsonObject {
  [key: string]: JsonValue | undefined
}

type TextNodeMeta = Readonly<Record<string, unknown>>

export function getPendingTextComposerPrompt(meta: TextNodeMeta): string {
  return meta.composerPromptPending === true && typeof meta.composerPrompt === "string"
    ? meta.composerPrompt
    : ""
}

export function buildTextIterationContext(input: {
  readonly currentContent?: string
  readonly upstreamText?: readonly string[]
}): string[] {
  const sources = [input.currentContent ?? "", ...(input.upstreamText ?? [])]
  return [...new Set(sources.map((value) => value.trim()).filter(Boolean))]
}

export function completeTextIterationMeta(
  meta: TextNodeMeta,
  result: { readonly content: string; readonly updatedAt: string },
): JsonObject {
  return {
    ...meta,
    kind: "text-node",
    asuiNode: "text-node",
    editorMode: "writing",
    content: result.content,
    prompt: result.content,
    composerPrompt: "",
    composerPromptPending: false,
    updatedAt: result.updatedAt,
  } as JsonObject
}
