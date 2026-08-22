import type { CanvasDataState } from "./data-graph"

export function hasUsableCanvasTextPrompt(prompts: readonly string[]): boolean {
  return prompts.some((prompt) => prompt.trim().length > 0)
}

export const UPSTREAM_MISSING_MESSAGE = "上游引用缺失，请重新连接后生成"

export type GenerationGateInput = {
  /** The node's own state in the data graph. */
  readonly nodeDataState: CanvasDataState
  /** State of the transfer generation will actually send, when resolved. */
  readonly transferState?: CanvasDataState
  readonly hasUsablePrompt: boolean
  readonly isBusy?: boolean
  /** A task already submitted to the provider; see below. */
  readonly isResumableTask?: boolean
}

export type GenerationGate =
  | { readonly allowed: true }
  | {
      readonly allowed: false
      readonly reason: "missing" | "no-prompt" | "busy"
      readonly message: string
    }

/**
 * One decision for "may this node generate now", shared by the composer's
 * submit button and by the generation calls themselves.
 *
 * Both used to decide this separately, with the upstream-missing message
 * written out at each site, so the button and the action could disagree about
 * whether a run was allowed.
 *
 * A resumable task — one the provider has already accepted — bypasses the
 * upstream and prompt checks: the work is already in flight and paid for, and
 * refusing to poll it would strand the result. It still yields to a run that
 * is currently in progress.
 */
export function resolveGenerationGate(input: GenerationGateInput): GenerationGate {
  if (input.isBusy) {
    return { allowed: false, reason: "busy", message: "正在生成中，请稍候" }
  }

  if (input.isResumableTask) return { allowed: true }

  if (input.nodeDataState === "missing" || input.transferState === "missing") {
    return { allowed: false, reason: "missing", message: UPSTREAM_MISSING_MESSAGE }
  }

  if (!input.hasUsablePrompt) {
    return { allowed: false, reason: "no-prompt", message: "请先填写或连接提示词" }
  }

  return { allowed: true }
}
