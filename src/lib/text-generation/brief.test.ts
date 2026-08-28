import { describe, expect, it, vi } from "vitest"

import {
  TEXT_BRIEF_SYSTEM_PROMPT,
  buildTextBriefUserMessage,
  generateTextBrief,
  unwrapBriefText,
  type TextBriefCredentials,
} from "./brief"

const openai: TextBriefCredentials = {
  protocol: "openai-compatible",
  baseUrl: "https://api.example.com/v1",
  apiKey: "secret",
  model: "gpt-4.1-mini",
}

const okResponse = (content: string) =>
  Response.json({ choices: [{ message: { content } }] })

describe("text brief user message", () => {
  it("treats the latest instruction as an edit to the current result", () => {
    expect(TEXT_BRIEF_SYSTEM_PROMPT).toContain("按本次修改意见重写")
  })

  it("sends only what the user typed when nothing is linked", () => {
    expect(buildTextBriefUserMessage({ prompt: "  一个机器人在屋顶看星星  " }))
      .toBe("一个机器人在屋顶看星星")
  })

  it("presents upstream content as settled rather than as a competing request", () => {
    const message = buildTextBriefUserMessage({
      prompt: "改成雨夜",
      upstreamText: ["机器人在屋顶看星星"],
    })

    expect(message).toContain("上游内容：")
    expect(message).toContain("机器人在屋顶看星星")
    expect(message).toContain("本次要求：")
    expect(message).toContain("改成雨夜")
  })

  it("can run on the link alone, so a wired node needs no typing", () => {
    const message = buildTextBriefUserMessage({ upstreamText: ["设定"], prompt: "" })

    expect(message).toContain("设定")
    expect(message).toContain("展开成可直接用于生成的画面描述")
  })
})

describe("unwrapBriefText", () => {
  it("drops a fence the model added despite being told not to", () => {
    expect(unwrapBriefText("```\n一段描述\n```")).toBe("一段描述")
    expect(unwrapBriefText("```json\n一段描述\n```")).toBe("一段描述")
  })

  it("leaves ordinary prose alone", () => {
    expect(unwrapBriefText("  一段描述  ")).toBe("一段描述")
  })
})

describe("generateTextBrief", () => {
  it("returns prose, not the JSON envelope the agent adapter asks for", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse("夜色落在城市上空。"))

    await expect(generateTextBrief({ prompt: "写点什么" }, openai, { fetchImpl }))
      .resolves.toBe("夜色落在城市上空。")
  })

  it("authenticates each protocol the way that provider expects", async () => {
    const headersFor = async (credentials: TextBriefCredentials) => {
      const fetchImpl = vi.fn().mockResolvedValue(okResponse("内容"))
      await generateTextBrief({ prompt: "写点什么" }, credentials, { fetchImpl })
      return fetchImpl.mock.calls[0][1].headers as Record<string, string>
    }

    expect(await headersFor(openai)).toMatchObject({ Authorization: "Bearer secret" })
    expect(
      await headersFor({
        ...openai,
        protocol: "anthropic",
        baseUrl: "https://api.anthropic.com",
        model: "claude-sonnet-4",
      })
    ).toMatchObject({ "x-api-key": "secret", "anthropic-version": "2023-06-01" })
    expect(
      await headersFor({
        ...openai,
        protocol: "vertex-express",
        baseUrl: "https://aiplatform.googleapis.com",
        model: "gemini-3-pro",
      })
    ).toMatchObject({ "x-goog-api-key": "secret" })
  })

  it("uses the full project path for project-scoped Vertex", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse("内容"))

    await generateTextBrief(
      { prompt: "写点什么" },
      {
        ...openai,
        protocol: "vertex-project",
        baseUrl: "https://aiplatform.googleapis.com",
        projectId: "neat-gasket-504407-s6",
        location: "global",
        model: "gemini-2.5-flash",
      },
      { fetchImpl },
    )

    expect(fetchImpl.mock.calls[0][0]).toBe(
      "https://aiplatform.googleapis.com/v1/projects/neat-gasket-504407-s6/locations/global/publishers/google/models/gemini-2.5-flash:generateContent",
    )
    expect(fetchImpl.mock.calls[0][1].headers).toMatchObject({ "x-goog-api-key": "secret" })
  })

  it("omits temperature for the model family that rejects it", async () => {
    const bodyFor = async (model: string) => {
      const fetchImpl = vi.fn().mockResolvedValue(okResponse("内容"))
      await generateTextBrief({ prompt: "写点什么" }, { ...openai, model }, { fetchImpl })
      return JSON.parse(fetchImpl.mock.calls[0][1].body as string)
    }

    expect(await bodyFor("gpt-4.1-mini")).toHaveProperty("temperature")
    expect(await bodyFor("gpt-5.1")).not.toHaveProperty("temperature")
  })

  it("refuses to call the provider with nothing to expand", async () => {
    const fetchImpl = vi.fn()

    await expect(generateTextBrief({ prompt: "   " }, openai, { fetchImpl })).rejects.toThrow(
      "请先写下你想生成的内容"
    )
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("reports the provider's status rather than a blank node", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("", { status: 429 }))

    await expect(generateTextBrief({ prompt: "写点什么" }, openai, { fetchImpl })).rejects.toThrow(
      "HTTP 429"
    )
  })

  it("preserves a safe Google reason so a disabled service can be fixed", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({
      error: {
        code: 403,
        message: "Agent Platform API has not been used in project 123 before or it is disabled.",
        status: "PERMISSION_DENIED",
        details: [{
          "@type": "type.googleapis.com/google.rpc.ErrorInfo",
          reason: "SERVICE_DISABLED",
          domain: "googleapis.com",
          metadata: { service: "aiplatform.googleapis.com", consumer: "projects/123" },
        }],
      },
    }, { status: 403 }))

    await expect(generateTextBrief(
      { prompt: "写点什么" },
      {
        ...openai,
        protocol: "vertex-express",
        baseUrl: "https://aiplatform.googleapis.com",
        model: "gemini-3.5-flash",
      },
      { fetchImpl },
    )).rejects.toThrow("密钥所属项目尚未启用 Vertex AI API")
  })

  it("treats an empty completion as a failure, not as new content", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse("   "))

    await expect(generateTextBrief({ prompt: "写点什么" }, openai, { fetchImpl })).rejects.toThrow(
      "没有返回内容"
    )
  })
})
