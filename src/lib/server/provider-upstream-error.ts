type GoogleErrorDetail = {
  readonly reason?: unknown
  readonly metadata?: unknown
}

type GoogleErrorPayload = {
  readonly error?: {
    readonly message?: unknown
    readonly details?: unknown
  }
}

function googleErrorReason(payload: GoogleErrorPayload): string {
  const details = Array.isArray(payload.error?.details)
    ? payload.error.details as GoogleErrorDetail[]
    : []
  return details.find((detail) => typeof detail?.reason === "string")?.reason as string | undefined ?? ""
}

export async function providerUpstreamErrorMessage(
  response: Response,
  label: string,
): Promise<string> {
  const raw = (await response.text().catch(() => "")).slice(0, 32_000)
  let payload: GoogleErrorPayload = {}
  try {
    payload = JSON.parse(raw) as GoogleErrorPayload
  } catch {
    // Non-JSON provider errors still retain the HTTP status below.
  }

  const reason = googleErrorReason(payload)
  if (reason === "SERVICE_DISABLED") {
    return `${label}失败（HTTP ${response.status}）：密钥所属项目尚未启用 Vertex AI API（aiplatform.googleapis.com）。请在同一 Google Cloud 项目中启用后重试。`
  }
  if (reason === "CREDENTIALS_MISSING") {
    return `${label}失败（HTTP ${response.status}）：当前请求没有可用凭据，或 Key 类型与所选 Vertex 连接不匹配。`
  }
  if (/API_KEY_INVALID|API_KEY_SERVICE_BLOCKED|API_KEY_HTTP_REFERRER_BLOCKED/i.test(reason)) {
    return `${label}失败（HTTP ${response.status}）：API Key 无效，或 Key 的 API/IP/来源限制阻止了 Vertex AI。`
  }
  if (response.status === 401) {
    return `${label}失败（HTTP 401）：Key 未被 Google 接受。请确认没有把 AI Studio Key、Vertex 项目 Key 与 Vertex Express Key 混用。`
  }
  if (response.status === 403) {
    return `${label}失败（HTTP 403）：模型名可用不代表当前 Key 有调用权限。请检查连接类型、Vertex AI API、项目 IAM、Key 的 API/IP 限制、结算和配额。`
  }
  return `${label}失败（HTTP ${response.status}）`
}
