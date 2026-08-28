import { NextResponse } from "next/server"
import { z } from "zod"

import { resolveProviderConnectionConfig } from "@/lib/server/provider-config"
import { validateJsonSameOriginWrite } from "@/lib/server/request-security"
import { checkTextModelHealth } from "@/lib/server/text-model-health"

const requestSchema = z.object({
  connectionId: z.string().uuid(),
  model: z.string().trim().min(1).max(512),
}).strict()

export async function POST(request: Request): Promise<Response> {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 })
  }
  const parsed = requestSchema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: "请求参数不正确" }, { status: 400 })

  const connection = resolveProviderConnectionConfig(parsed.data.connectionId)
  if (!connection) return NextResponse.json({ error: "模型连接不存在" }, { status: 404 })
  if (connection.slot !== "text") {
    return NextResponse.json({ error: "仅支持文字模型可用性检测" }, { status: 400 })
  }
  if (!connection.secret) {
    return NextResponse.json({ error: "连接尚未配置 API Key" }, { status: 400 })
  }

  return NextResponse.json(await checkTextModelHealth(connection, parsed.data.model))
}
