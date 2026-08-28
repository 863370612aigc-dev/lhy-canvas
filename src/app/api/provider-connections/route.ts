import { NextResponse } from "next/server"

import {
  activateProviderConnection,
  deleteProviderConnection,
  listProviderConnections,
  providerConnectionActivationSchema,
  providerConnectionInputSchema,
  upsertProviderConnection,
} from "@/lib/server/provider-config"
import { validateJsonSameOriginWrite, validateSameOriginWrite } from "@/lib/server/request-security"

async function readJson(request: Request) {
  try {
    return await request.json() as unknown
  } catch {
    return null
  }
}

function errorResponse(error: unknown) {
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "模型连接配置不正确" },
    { status: 400 },
  )
}

export async function GET(): Promise<Response> {
  try {
    return NextResponse.json(listProviderConnections())
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "无法读取本机模型连接" },
      { status: 500 },
    )
  }
}

export async function POST(request: Request): Promise<Response> {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected
  const parsed = providerConnectionInputSchema.safeParse(await readJson(request))
  if (!parsed.success) return NextResponse.json({ error: "模型连接配置不正确" }, { status: 400 })
  try {
    return NextResponse.json(upsertProviderConnection(parsed.data))
  } catch (error) {
    return errorResponse(error)
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected
  const parsed = providerConnectionActivationSchema.safeParse(await readJson(request))
  if (!parsed.success) return NextResponse.json({ error: "当前连接参数不正确" }, { status: 400 })
  try {
    return NextResponse.json(activateProviderConnection(parsed.data.slot, parsed.data.connectionId))
  } catch (error) {
    return errorResponse(error)
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const rejected = validateSameOriginWrite(request)
  if (rejected) return rejected
  const id = new URL(request.url).searchParams.get("id")?.trim()
  if (!id) return NextResponse.json({ error: "模型连接 id 不正确" }, { status: 400 })
  try {
    return NextResponse.json(deleteProviderConnection(id))
  } catch (error) {
    return errorResponse(error)
  }
}

