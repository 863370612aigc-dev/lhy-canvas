import { NextResponse } from "next/server"

export function validateSameOriginWrite(request: Request): Response | null {
  let target: URL
  try { target = new URL(request.url) } catch { return NextResponse.json({ error: "请求地址不正确" }, { status: 400 }) }
  if (!isLoopbackHostname(target.hostname)) {
    return NextResponse.json({ error: "写操作仅允许访问本机服务" }, { status: 403 })
  }
  const origin = request.headers.get("origin")
  if (origin && !isSameLocalOrigin(origin, request.url)) {
    return NextResponse.json({ error: "不允许跨来源执行此操作" }, { status: 403 })
  }
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "不允许跨来源执行此操作" }, { status: 403 })
  }
  return null
}

function isLoopbackHostname(hostname: string) {
  const normalized = hostname.toLowerCase()
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1" || normalized === "[::1]"
}

function isSameLocalOrigin(origin: string, requestUrl: string): boolean {
  try {
    const source = new URL(origin)
    const target = new URL(requestUrl)
    if (source.origin === target.origin) return true
    const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"])
    return source.protocol === target.protocol && source.port === target.port && loopbackHosts.has(source.hostname) && loopbackHosts.has(target.hostname)
  } catch {
    return false
  }
}

export function validateJsonSameOriginWrite(request: Request): Response | null {
  const rejected = validateSameOriginWrite(request)
  if (rejected) return rejected

  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase()
  if (contentType !== "application/json") {
    return NextResponse.json({ error: "Content-Type 必须是 application/json" }, { status: 415 })
  }
  return null
}
