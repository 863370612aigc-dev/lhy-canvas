export function providerHostname(baseUrl: string | undefined): string {
  if (!baseUrl) return ""
  try {
    const url = new URL(baseUrl)
    return url.protocol === "https:" ? url.hostname.toLowerCase() : ""
  } catch {
    return ""
  }
}

export function isVolcengineArkHost(baseUrl: string | undefined) {
  const host = providerHostname(baseUrl)
  return /^ark\.[a-z0-9-]+\.volces\.com$/.test(host)
}

export function isMiniMaxHost(baseUrl: string | undefined) {
  const host = providerHostname(baseUrl)
  return host === "api.minimax.io" || host === "api.minimaxi.com"
}

export function isWanHost(baseUrl: string | undefined) {
  const host = providerHostname(baseUrl)
  return host === "dashscope.aliyuncs.com" ||
    host === "dashscope-intl.aliyuncs.com" ||
    host === "dashscope-us.aliyuncs.com" ||
    /^[a-z0-9-]+\.(?:cn-beijing|ap-southeast-1)\.maas\.aliyuncs\.com$/.test(host)
}

export function isVertexHost(baseUrl: string | undefined) {
  const host = providerHostname(baseUrl)
  return host === "aiplatform.googleapis.com" || /^[a-z0-9-]+-aiplatform\.googleapis\.com$/.test(host)
}
