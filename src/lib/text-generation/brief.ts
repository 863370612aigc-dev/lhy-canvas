/**
 * Plain-text completion for the text node's composer.
 *
 * The agent's text adapter answers a different question — it interprets an
 * instruction into a structured plan for the orchestrator. A text node needs
 * only prose back: whatever it holds becomes the prompt for every node wired
 * downstream of it, so a JSON envelope here would end up inside an image
 * prompt. The two share the endpoint builders and nothing else.
 */

import {
  createAnthropicEndpoint,
  createEndpoint,
  createVertexProjectEndpoint,
  createVertexEndpoint,
  responseText,
  type ChatCompletionPayload,
} from "@/lib/canvas-agent/adapters/text-model"
import type { ProviderProtocol } from "@/lib/server/provider-config"
import { providerUpstreamErrorMessage } from "@/lib/server/provider-upstream-error"

export const TEXT_BRIEF_SYSTEM_PROMPT = `你是画布创作工具中的文本节点。用户写下一个想法、场景或角色设定，你把它展开成一段可以直接驱动图像或视频生成的中文创作描述。

要求：
- 只输出这段描述本身，不要解释、不要标题、不要 Markdown 代码块、不要 JSON。
- 保留用户明确给出的主体、数量、比例、时长、风格词与限制条件，风格词原样保留，不要换成同义的通用词。
- 补足画面必需的具体决定：主体外观、动作、环境、光线、镜头与画质取向。
- 长度控制在 120 到 260 个汉字之间，写成连贯的一段，不要分点。
- 如果用户提供了上游内容，把第一段视为当前版本，其余内容视为外部设定；本次要求包含修改意见时，按本次修改意见重写，同时保留没有被要求改变的设定。`

export type TextBriefCredentials = {
  readonly protocol: ProviderProtocol
  readonly baseUrl: string
  readonly apiKey: string
  readonly model: string
  readonly projectId?: string
  readonly location?: string
}

export type TextBriefInput = {
  /** What the user typed in the composer. May be empty when only upstream text exists. */
  readonly prompt: string
  /** Content of the nodes wired into this one, in link order. */
  readonly upstreamText?: readonly string[]
}

export type TextBriefOptions = {
  readonly fetchImpl?: typeof fetch
  readonly timeoutMs?: number
}

const MAX_UPSTREAM_CHARS = 4_000

export function buildTextBriefUserMessage(input: TextBriefInput): string {
  const upstream = (input.upstreamText ?? [])
    .map((value) => value.trim())
    .filter(Boolean)
    .join("\n\n")
    .slice(0, MAX_UPSTREAM_CHARS)
  const prompt = input.prompt.trim()

  if (upstream && prompt) return `上游内容：\n${upstream}\n\n本次要求：\n${prompt}`
  if (upstream) return `上游内容：\n${upstream}\n\n本次要求：\n在上游内容的基础上展开成可直接用于生成的画面描述。`
  return prompt
}

function endpointFor(credentials: TextBriefCredentials): string {
  if (credentials.protocol === "vertex-project") {
    return createVertexProjectEndpoint(
      credentials.baseUrl,
      credentials.model,
      credentials.projectId ?? "",
      credentials.location ?? "",
    )
  }
  if (credentials.protocol === "vertex-express") {
    return createVertexEndpoint(credentials.baseUrl, credentials.model)
  }
  if (credentials.protocol === "anthropic") {
    return createAnthropicEndpoint(credentials.baseUrl)
  }
  return createEndpoint(credentials.baseUrl)
}

function headersFor(credentials: TextBriefCredentials): Record<string, string> {
  if (credentials.protocol === "vertex-express" || credentials.protocol === "vertex-project") {
    return { "Content-Type": "application/json", "x-goog-api-key": credentials.apiKey }
  }
  if (credentials.protocol === "anthropic") {
    return {
      "Content-Type": "application/json",
      "x-api-key": credentials.apiKey,
      "anthropic-version": "2023-06-01",
    }
  }
  return { "Content-Type": "application/json", Authorization: `Bearer ${credentials.apiKey}` }
}

function bodyFor(credentials: TextBriefCredentials, userMessage: string): unknown {
  if (credentials.protocol === "vertex-express" || credentials.protocol === "vertex-project") {
    return {
      systemInstruction: { parts: [{ text: TEXT_BRIEF_SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: userMessage }] }],
      generationConfig: { temperature: 0.7 },
    }
  }
  if (credentials.protocol === "anthropic") {
    return {
      model: credentials.model,
      max_tokens: 2_048,
      system: TEXT_BRIEF_SYSTEM_PROMPT,
      messages: [{ role: "user", content: userMessage }],
    }
  }
  // GPT-5 rejects an explicit temperature; the agent adapter carries the same guard.
  const supportsTemperature = !/^gpt-5(?:[.\-]|$)/i.test(credentials.model.trim())
  return {
    model: credentials.model,
    ...(supportsTemperature ? { temperature: 0.7 } : {}),
    messages: [
      { role: "system", content: TEXT_BRIEF_SYSTEM_PROMPT },
      { role: "user", content: userMessage },
    ],
  }
}

/** Strips a fenced block a model may wrap the answer in despite the instruction. */
export function unwrapBriefText(value: string): string {
  const trimmed = value.trim()
  const fenced = trimmed.match(/^```[a-z]*\n([\s\S]*?)\n?```$/i)
  return (fenced ? fenced[1] : trimmed).trim()
}

export async function generateTextBrief(
  input: TextBriefInput,
  credentials: TextBriefCredentials,
  { fetchImpl = fetch, timeoutMs = 60_000 }: TextBriefOptions = {}
): Promise<string> {
  const userMessage = buildTextBriefUserMessage(input)
  if (!userMessage.trim()) throw new Error("请先写下你想生成的内容")

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(endpointFor(credentials), {
      method: "POST",
      headers: headersFor(credentials),
      body: JSON.stringify(bodyFor(credentials, userMessage)),
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new Error(await providerUpstreamErrorMessage(response, "文本模型请求"))
    }
    const content = unwrapBriefText(responseText((await response.json()) as ChatCompletionPayload))
    if (!content) throw new Error("文本模型没有返回内容")
    return content
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("文本模型请求超时")
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}
