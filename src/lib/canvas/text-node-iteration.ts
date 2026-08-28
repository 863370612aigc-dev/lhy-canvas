import type { JsonObject } from "@tldraw/utils"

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
