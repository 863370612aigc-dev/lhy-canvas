/**
 * Turn a failed generation into a category, a cause, and a next step.
 *
 * The client used to throw the response body as a bare string and drop the
 * HTTP status, so a rejected key, a wrong model name, rate limiting, and a
 * provider outage all reached the user as the same opaque sentence with no
 * indication of whether retrying could possibly help.
 *
 * The status is trusted over the message when both are present: a 429 body
 * usually talks about quota, which reads like a billing problem.
 */

/** Carries the HTTP status through the throw so it can still be classified. */
export class GenerationRequestError extends Error {
  readonly status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = "GenerationRequestError"
    this.status = status
  }
}

export const GENERATION_CANCELLED_MESSAGE = "已取消生成"

/**
 * A run the user stopped on purpose.
 *
 * This has to be answered before classification, not after: an aborted fetch
 * rejects with wording like "aborted"/"中断", which `kindFromMessage` reads as
 * a network fault. The user would then be told to check their connection over
 * something they did deliberately, and the node would be left in an error
 * state rather than simply idle.
 */
export function isGenerationCancellation(error: unknown): boolean {
  if (typeof DOMException !== "undefined" && error instanceof DOMException) {
    return error.name === "AbortError"
  }
  return error instanceof Error && error.name === "AbortError"
}

/**
 * What became of a generation attempt that did not return a result: the user
 * stopped it, or it genuinely failed.
 */
export type GenerationOutcome =
  | { readonly kind: "cancelled"; readonly message: string }
  | { readonly kind: "failed"; readonly failure: GenerationFailure }

/** Decide once whether a thrown value is a cancellation or a real failure. */
export function resolveGenerationOutcome(error: unknown): GenerationOutcome {
  if (isGenerationCancellation(error)) {
    return { kind: "cancelled", message: GENERATION_CANCELLED_MESSAGE }
  }
  return { kind: "failed", failure: classifyThrownGenerationFailure(error) }
}

/** Classify anything thrown by a generation call. */
export function classifyThrownGenerationFailure(error: unknown): GenerationFailure {
  if (error instanceof GenerationRequestError) {
    return classifyGenerationFailure({ status: error.status, message: error.message })
  }
  return classifyGenerationFailure({
    message: error instanceof Error ? error.message : "",
  })
}

export type GenerationFailureKind =
  | "auth"
  | "not-found"
  | "rate-limit"
  | "timeout"
  | "network"
  | "upstream"
  | "invalid-request"
  | "unknown"

export type GenerationFailure = {
  readonly kind: GenerationFailureKind
  /** What happened, including the provider's own wording when there is any. */
  readonly message: string
  /** What the user can do about it. */
  readonly nextStep: string
  /** Whether repeating the same request could succeed. */
  readonly retryable: boolean
}

type FailureTemplate = {
  readonly kind: GenerationFailureKind
  readonly summary: string
  readonly nextStep: string
  readonly retryable: boolean
}

const TEMPLATES: Record<GenerationFailureKind, FailureTemplate> = {
  auth: {
    kind: "auth",
    summary: "服务商拒绝了这次请求的身份验证",
    nextStep: "请在 API 配置中检查 API Key 是否正确、是否过期或额度已停用",
    retryable: false,
  },
  "not-found": {
    kind: "not-found",
    summary: "服务商找不到请求的模型或接口",
    nextStep: "请确认模型名称拼写，以及该模型在当前 Base URL 下是否可用",
    retryable: false,
  },
  "rate-limit": {
    kind: "rate-limit",
    summary: "触发了服务商的调用频率或配额限制",
    nextStep: "请稍等片刻再试；批量生成时可把数量调小",
    retryable: true,
  },
  timeout: {
    kind: "timeout",
    summary: "等待服务商响应超时",
    nextStep: "请检查网络或代理后重试；视频类模型耗时较长，可稍后再看结果",
    retryable: true,
  },
  network: {
    kind: "network",
    summary: "无法连接到服务商",
    nextStep: "请检查网络、代理和 Base URL 是否可访问",
    retryable: true,
  },
  upstream: {
    kind: "upstream",
    summary: "服务商内部错误",
    nextStep: "这通常是对方的临时故障，稍后重试即可",
    retryable: true,
  },
  "invalid-request": {
    kind: "invalid-request",
    summary: "服务商认为请求参数不合法",
    nextStep: "请检查提示词、尺寸和模型参数；重复提交同样的请求不会成功",
    retryable: false,
  },
  unknown: {
    kind: "unknown",
    summary: "生成失败",
    nextStep: "请重试一次；若持续失败，请检查 API 配置与服务商状态",
    retryable: true,
  },
}

function kindFromStatus(status: number): GenerationFailureKind | null {
  if (status === 401 || status === 403) return "auth"
  if (status === 404) return "not-found"
  if (status === 408) return "timeout"
  if (status === 429) return "rate-limit"
  if (status === 400 || status === 422) return "invalid-request"
  if (status >= 500) return "upstream"
  return null
}

function kindFromMessage(message: string): GenerationFailureKind | null {
  const text = message.toLowerCase()
  if (/超时|timed? ?out|abort|etimedout/.test(text)) return "timeout"
  if (/中断|fetch failed|econnrefused|enotfound|network|dns/.test(text)) return "network"
  if (/401|403|unauthorized|forbidden|invalid api key|api key/.test(text)) return "auth"
  if (/404|not found|no such model|未找到|不存在/.test(text)) return "not-found"
  if (/429|rate limit|too many requests|限流|配额/.test(text)) return "rate-limit"
  if (/5\d{2}|internal server error|bad gateway/.test(text)) return "upstream"
  return null
}

export function classifyGenerationFailure(input: {
  status?: number
  message?: string
}): GenerationFailure {
  const detail = input.message?.trim() ?? ""
  const kind =
    (typeof input.status === "number" ? kindFromStatus(input.status) : null) ??
    (detail ? kindFromMessage(detail) : null) ??
    "unknown"
  const template = TEMPLATES[kind]

  return {
    kind: template.kind,
    message: detail ? `${template.summary}：${detail}` : template.summary,
    nextStep: template.nextStep,
    retryable: template.retryable,
  }
}
