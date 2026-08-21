import { NextResponse } from "next/server"

import { PROVIDER_SLOTS, providerConfigInputSchema, type ProviderSlot, clearProviderConfig, getProviderMetadata, setProviderConfig } from "@/lib/server/provider-config"
import { validateJsonSameOriginWrite, validateSameOriginWrite } from "@/lib/server/request-security"

function isSlot(value: string | null): value is ProviderSlot { return value !== null && (PROVIDER_SLOTS as readonly string[]).includes(value) }
export async function GET(): Promise<Response> { return NextResponse.json(PROVIDER_SLOTS.map(getProviderMetadata)) }
export async function POST(request: Request): Promise<Response> {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected
  let raw: unknown
  try { raw = await request.json() } catch { return NextResponse.json({ error: "请求格式不正确" }, { status: 400 }) }
  const parsed = providerConfigInputSchema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: "Provider 配置不正确" }, { status: 400 })
  try { const { slot, ...input } = parsed.data; return NextResponse.json(setProviderConfig(slot, input)) }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Provider 配置不正确" }, { status: 400 }) }
}
export async function DELETE(request: Request): Promise<Response> {
  const rejected = validateSameOriginWrite(request)
  if (rejected) return rejected
  const slot = new URL(request.url).searchParams.get("slot")
  if (!isSlot(slot)) return NextResponse.json({ error: "slot 不正确" }, { status: 400 })
  clearProviderConfig(slot)
  return NextResponse.json(getProviderMetadata(slot))
}
