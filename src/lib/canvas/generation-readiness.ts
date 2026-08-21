export function hasUsableCanvasTextPrompt(prompts: readonly string[]): boolean {
  return prompts.some((prompt) => prompt.trim().length > 0)
}
