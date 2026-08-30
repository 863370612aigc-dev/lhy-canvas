import { z } from "zod"

import { resolveProviderConfig } from "../../../../lib/server/provider-config"
import { validateJsonSameOriginWrite } from "../../../../lib/server/request-security"
import { createUsageRecord } from "../../../../lib/canvas/usage-record"
import { appendUsageRecord } from "../../../../lib/server/usage-ledger"
import { generateTextBrief } from "../../../../lib/text-generation/brief"

const generateTextRequestSchema = z.object({
  model: z.string().trim().min(1).max(512).optional(),
  prompt: z.string().max(20_000).optional(),
  upstreamText: z.array(z.string().max(20_000)).max(20).optional(),
}).strict()

export async function POST(request: Request) {
  const rejected = validateJsonSameOriginWrite(request)
  if (rejected) return rejected

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return Response.json({ error: "请求格式不正确" }, { status: 400 })
  }

  const parsed = generateTextRequestSchema.safeParse(raw)
  if (!parsed.success) {
    return Response.json({ error: "请求参数不正确" }, { status: 400 })
  }

  const provider = resolveProviderConfig("text")
  if (!provider || !provider.secret) {
    await appendUsageRecord(
      createUsageRecord({ modality: "text", outcome: "rejected", model: parsed.data.model })
    )
    return Response.json({ error: "文本模型未配置，请先在设置中填写文本 Provider" }, { status: 400 })
  }

  const model = parsed.data.model?.trim() || provider.model

  try {
    const content = await generateTextBrief(
      {
        prompt: parsed.data.prompt ?? "",
        ...(parsed.data.upstreamText ? { upstreamText: parsed.data.upstreamText } : {}),
      },
      {
        protocol: provider.protocol,
        baseUrl: provider.baseUrl,
        apiKey: provider.secret,
        // The node may pin a model; the provider's default is the fallback.
        model,
        ...(provider.projectId ? { projectId: provider.projectId } : {}),
        ...(provider.location ? { location: provider.location } : {}),
      }
    )
    await appendUsageRecord(
      createUsageRecord({
        modality: "text",
        outcome: "succeeded",
        model,
        provider: provider.protocol,
      })
    )
    return Response.json({ content })
  } catch (error) {
    await appendUsageRecord(
      createUsageRecord({
        modality: "text",
        outcome: "failed",
        model,
        provider: provider.protocol,
      })
    )
    return Response.json(
      { error: error instanceof Error ? error.message : "文本生成失败" },
      { status: 502 }
    )
  }
}
