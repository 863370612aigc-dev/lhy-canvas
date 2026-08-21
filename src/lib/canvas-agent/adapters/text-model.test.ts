import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import { persistCanvasAsset } from "../../canvas/asset-storage"
import {
  cleanupAssetResolutionFixtures,
  createAssetResolutionFixture,
  createBrokenAssetDataRoot,
} from "../../canvas/asset-storage.test-support"
import { createTextModelAdapter } from "./text-model"

const roots: string[] = []

afterEach(async () => {
  delete process.env.LHY_CANVAS_DATA_DIR
  await cleanupAssetResolutionFixtures()
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))
  )
})

describe("text model adapter", () => {
  it("requests structured JSON output from OpenRouter", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("https://openrouter.ai/api/v1/chat/completions")
      const requestBody = JSON.parse(String(init?.body)) as {
        response_format?: { type?: string }
        temperature?: number
      }
      expect(requestBody.response_format).toEqual({ type: "json_object" })
      expect(requestBody.temperature).toBeUndefined()
      return Response.json({
        choices: [{
          message: {
            content: JSON.stringify({
              message: "我会整理并生成图片。",
              summary: "图片生成",
              normalizedInstruction: "生成一张图片",
              intent: "image",
            }),
          },
        }],
      })
    })
    const adapter = createTextModelAdapter({ fetchImpl })

    await adapter.interpret(
      { userInstruction: "生成一张图片" },
      {
        baseUrl: "https://openrouter.ai/",
        apiKey: "text-secret",
        model: "gpt-5.5",
      }
    )
  })

  it("parses a structured interpretation from an OpenAI-compatible response", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const requestBody = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string; content: string }>
      }
      expect(requestBody.messages[0].content).toContain(
        "subject and action, environment and narrative moment"
      )
      expect(requestBody.messages[0].content).toContain(
        "Do not use generic filler"
      )
      expect(requestBody.messages[0].content).toContain(
        "first expand WHAT IS VISIBLY HAPPENING"
      )
      expect(requestBody.messages[0].content).toContain(
        "支撑脚压住草叶"
      )
      expect(requestBody.messages[0].content).toContain(
        "not merely a list of quality constraints"
      )
      expect(requestBody.messages[0].content).toContain(
        "shot movement, subject motion, timing, continuity, and ending frame"
      )
      expect(requestBody.messages[0].content).toContain(
        "Preserve every user-supplied style term verbatim"
      )
      expect(requestBody.messages[0].content).toContain(
        "camera support, focal length, movement path"
      )
      expect(requestBody.messages[0].content).toContain(
        "respond like a normal capable AI assistant"
      )
      expect(requestBody.messages[0].content).toContain(
        "smallest grouped question needed to proceed"
      )
      expect(requestBody.messages.slice(1, 3)).toEqual([
        { role: "user", content: "你能做什么" },
        {
          role: "assistant",
          content: "我可以帮助你进行图片和视频创作。",
        },
      ])
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                message: "我会生成 4 张国风茶饮海报并写回画布。",
                summary: "4 张 3:4 国风茶饮海报",
                normalizedInstruction: "生成 4 张国风茶饮海报，比例 3:4。",
                intent: "image",
                target: { mediaType: "image", count: 4 },
              }),
            },
          },
        ],
      })
    })
    const adapter = createTextModelAdapter({ fetchImpl })

    const result = await adapter.interpret(
      {
        userInstruction: "生成4张国风茶饮海报，比例3:4",
        conversationHistory: [
          { role: "user", content: "你能做什么" },
          {
            role: "assistant",
            content: "我可以帮助你进行图片和视频创作。",
          },
        ],
      },
      {
        baseUrl: "https://text.example.com/v1",
        apiKey: "text-secret",
        model: "text-model",
      }
    )

    expect(result).toMatchObject({ intent: "image", target: { count: 4 } })
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://text.example.com/v1/chat/completions",
      expect.objectContaining({ method: "POST" })
    )
  })

  it("accepts a natural conversation response", async () => {
    const adapter = createTextModelAdapter({
      fetchImpl: vi.fn(async () =>
        Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  message:
                    "有什么我可以帮你的吗？比如：\n\n• 生成图片\n• 生成视频\n\n请告诉我你的需求！",
                  summary: "普通对话",
                  normalizedInstruction: "你是谁",
                  intent: "conversation",
                }),
              },
            },
          ],
        })
      ),
    })

    const result = await adapter.interpret(
      { userInstruction: "你是谁" },
      {
        baseUrl: "https://text.example.com/v1",
        apiKey: "text-secret",
        model: "text-model",
      }
    )

    expect(result).toMatchObject({
      intent: "conversation",
      summary: "普通对话",
    })
  })

  it("keeps a conversation response when the model uses an unknown target media type", async () => {
    const adapter = createTextModelAdapter({
      fetchImpl: vi.fn(async () =>
        Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  message: "你好，我可以帮你生成图片或视频。",
                  summary: "用户打招呼",
                  normalizedInstruction: "等待用户提出图片或视频创作需求。",
                  intent: "conversation",
                  target: { mediaType: "unknown", count: 1 },
                }),
              },
            },
          ],
        })
      ),
    })

    const result = await adapter.interpret(
      { userInstruction: "你好" },
      {
        baseUrl: "https://openrouter.ai/",
        apiKey: "text-secret",
        model: "gpt-5.4",
      }
    )

    expect(result).toMatchObject({
      intent: "conversation",
      target: { count: 1 },
    })
    expect(result.target?.mediaType).toBeUndefined()
  })

  it("uses the user instruction when the model leaves the conversation brief empty", async () => {
    const adapter = createTextModelAdapter({
      fetchImpl: vi.fn(async () =>
        Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  message: "你好，我可以帮你生成图片或视频。",
                  summary: "用户问候",
                  normalizedInstruction: "",
                  intent: "conversation",
                }),
              },
            },
          ],
        })
      ),
    })

    const result = await adapter.interpret(
      { userInstruction: "你好" },
      {
        baseUrl: "https://openrouter.ai/",
        apiKey: "text-secret",
        model: "gpt-5.5",
      }
    )

    expect(result).toMatchObject({
      intent: "conversation",
      normalizedInstruction: "你好",
    })
  })

  it("attaches the selected image as visual input without mixing its URL into the text context", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const requestBody = JSON.parse(String(init?.body)) as {
        messages: Array<{
          role: string
          content:
            | string
            | Array<{
                type: string
                text?: string
                image_url?: { url: string; detail: string }
              }>
        }>
      }
      const userMessage = requestBody.messages.at(-1)
      expect(Array.isArray(userMessage?.content)).toBe(true)
      const parts = userMessage?.content as Array<{
        type: string
        text?: string
        image_url?: { url: string; detail: string }
      }>
      const textPart = parts.find((part) => part.type === "text")?.text ?? ""
      expect(textPart).toContain("替换标题")
      expect(textPart).not.toContain("private-source.png")
      expect(parts).toContainEqual({
        type: "image_url",
        image_url: {
          url: "https://example.test/private-source.png",
          detail: "low",
        },
      })
      return Response.json({
        choices: [
          {
            message: {
              content:
                '```json\n{"message":"我会按标注修改。","summary":"按标注修改图片","normalizedInstruction":"替换标题","intent":"image"}\n```',
            },
          },
        ],
      })
    })
    const adapter = createTextModelAdapter({ fetchImpl })

    const result = await adapter.interpret(
      {
        userInstruction: "按标注修改",
        context: {
          id: "context-1",
          createdAt: "2026-07-26T08:00:00.000Z",
          scope: "selection",
          selectedNodeId: "image-1",
          sourceNode: {
            id: "image-1",
            kind: "image",
            bounds: { x: 0, y: 0, w: 360, h: 480 },
            media: {
              referenceType: "url",
              mediaType: "image",
              src: "https://example.test/private-source.png",
            },
            referenceIds: [],
          },
          annotations: [
            {
              id: "annotation-1",
              sourceNodeId: "image-1",
              text: "替换标题",
              bounds: { x: 0, y: 0, w: 100, h: 40 },
            },
          ],
          connectedNodes: [],
          references: [],
        },
      },
      {
        baseUrl: "https://text.example.com/v1/chat/completions",
        apiKey: "text-secret",
        model: "text-model",
      }
    )

    expect(result.intent).toBe("image")
  })

  it("resolves a persisted local canvas image before sending it to the text model", async () => {
    const resolveImageUrl = vi.fn(async () => "data:image/png;base64,visible-image")
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const requestBody = JSON.parse(String(init?.body)) as {
        messages: Array<{
          content: string | Array<{
            type: string
            image_url?: { url: string; detail: string }
          }>
        }>
      }
      const content = requestBody.messages.at(-1)?.content
      expect(content).toEqual(expect.arrayContaining([
        {
          type: "image_url",
          image_url: {
            url: "data:image/png;base64,visible-image",
            detail: "low",
          },
        },
      ]))
      return Response.json({
        choices: [{
          message: {
            content: JSON.stringify({
              message: "我已经识别到当前图片。",
              summary: "基于当前图片继续创作",
              normalizedInstruction: "保留当前图片中的主体和构图继续创作。",
              intent: "image",
            }),
          },
        }],
      })
    })
    const adapter = createTextModelAdapter({ fetchImpl, resolveImageUrl })

    await adapter.interpret(
      {
        userInstruction: "基于这张图生成封面",
        context: {
          id: "context-local-image",
          createdAt: "2026-08-01T08:00:00.000Z",
          scope: "selection",
          selectedNodeId: "image-local",
          sourceNode: {
            id: "image-local",
            kind: "image",
            bounds: { x: 0, y: 0, w: 360, h: 480 },
            media: {
              referenceType: "url",
              mediaType: "image",
              src: "/canvas-assets/imported-image.png",
              mimeType: "image/png",
            },
            referenceIds: [],
          },
          annotations: [],
          connectedNodes: [],
          references: [],
        },
      },
      {
        baseUrl: "https://text.example.com/v1",
        apiKey: "text-secret",
        model: "text-model",
      }
    )

    expect(resolveImageUrl).toHaveBeenCalledWith({
      src: "/canvas-assets/imported-image.png",
      mimeType: "image/png",
    })
  })

  it("calls Vertex Express generateContent with the server-held API key", async () => {
    const instructionFixture = "vertex-user-instruction-fixture"
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe(
        "https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-2.5-flash:generateContent"
      )
      expect(init?.headers).toMatchObject({ "x-goog-api-key": "vertex-secret" })
      const body = JSON.parse(String(init?.body)) as {
        systemInstruction?: { parts?: Array<{ text?: string }> }
        contents?: Array<{ role?: string; parts?: Array<{ text?: string }> }>
      }
      expect(body.systemInstruction?.parts).toHaveLength(1)
      expect(body.contents?.at(-1)?.role).toBe("user")
      const userPayload = JSON.parse(body.contents?.at(-1)?.parts?.[0]?.text ?? "null") as {
        userInstruction?: string
      }
      expect(userPayload.userInstruction).toBe(instructionFixture)
      return Response.json({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                message: "我会生成竹林武者图片。",
                summary: "竹林武者图片",
                normalizedInstruction: "竹林中两位武者对峙。",
                intent: "image",
              }),
            }],
          },
        }],
      })
    })
    const adapter = createTextModelAdapter({ fetchImpl })

    const result = await adapter.interpret(
      { userInstruction: instructionFixture },
      {
        protocol: "vertex-express",
        baseUrl: "https://aiplatform.googleapis.com",
        apiKey: "vertex-secret",
        model: "gemini-2.5-flash",
      }
    )

    expect(result.intent).toBe("image")
  })

  it("rejects a non-Gemini model before calling Vertex", async () => {
    const fetchImpl = vi.fn()
    const adapter = createTextModelAdapter({ fetchImpl })

    await expect(adapter.interpret(
      { userInstruction: "你好" },
      {
        protocol: "vertex-express",
        baseUrl: "https://aiplatform.googleapis.com",
        apiKey: "vertex-secret",
        model: "gpt-4.1-mini",
      }
    )).rejects.toThrow("Vertex 模型名不兼容")
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("calls Anthropic Messages with the server-held key and no guessed path", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("https://api.anthropic.com/v1/messages")
      expect(init?.headers).toMatchObject({
        "x-api-key": "anthropic-secret",
        "anthropic-version": "2023-06-01",
      })
      const body = JSON.parse(String(init?.body)) as {
        model?: string
        max_tokens?: number
        system?: string
        messages?: Array<{ role?: string; content?: string }>
      }
      expect(body.model).toBe("claude-sonnet-4-20250514")
      expect(body.max_tokens).toBeGreaterThan(0)
      expect(body.system).toContain("Return one JSON object only")
      expect(body.messages?.at(-1)?.role).toBe("user")
      return Response.json({
        content: [{ type: "text", text: JSON.stringify({
          message: "我会生成图片。",
          summary: "图片生成",
          normalizedInstruction: "生成一张图片",
          intent: "image",
        }) }],
      })
    })
    const adapter = createTextModelAdapter({ fetchImpl })

    const result = await adapter.interpret(
      { userInstruction: "生成一张图片" },
      {
        protocol: "anthropic",
        baseUrl: "https://api.anthropic.com",
        apiKey: "anthropic-secret",
        model: "claude-sonnet-4-20250514",
      }
    )

    expect(result.intent).toBe("image")
  })

  it("resolves a private canvas image with the default shared resolver", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-text-model-private-"))
    roots.push(dataRoot)
    process.env.LHY_CANVAS_DATA_DIR = dataRoot
    const stored = await persistCanvasAsset(
      {
        bytes: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
          "base64"
        ),
        kind: "image",
        mimeType: "image/png",
      },
      { dataRoot, repositoryRoot: process.cwd() }
    )
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{ content: string | Array<{ image_url?: { url: string } }> }>
      }
      const content = body.messages.at(-1)?.content
      expect(Array.isArray(content)).toBe(true)
      expect((content as Array<{ image_url?: { url: string } }>)[1].image_url?.url)
        .toMatch(/^data:image\/png;base64,/)
      return Response.json({
        choices: [{ message: { content: JSON.stringify({
          message: "done",
          summary: "done",
          normalizedInstruction: "continue",
          intent: "image",
        }) } }],
      })
    })
    const adapter = createTextModelAdapter({ fetchImpl })

    await adapter.interpret(
      {
        userInstruction: "continue",
        context: {
          id: "private-context",
          createdAt: "2026-08-12T00:00:00.000Z",
          scope: "selection",
          selectedNodeId: "private-image",
          sourceNode: {
            id: "private-image",
            kind: "image",
            bounds: { x: 0, y: 0, w: 1, h: 1 },
            media: {
              referenceType: "url",
              mediaType: "image",
              src: stored.url,
              mimeType: "image/png",
            },
            referenceIds: [],
          },
          annotations: [],
          connectedNodes: [],
          references: [],
        },
      },
      { baseUrl: "https://example.test/v1", apiKey: "secret", model: "model" }
    )
  })

  it("resolves real private-first and legacy fallback bytes with the default resolver", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
      "base64"
    )
    const fixture = await createAssetResolutionFixture({
      privateBytes: Buffer.concat([png, Buffer.from("text-private")]),
      legacyCollisionBytes: Buffer.concat([png, Buffer.from("text-collision")]),
      legacyOnlyBytes: Buffer.concat([png, Buffer.from("text-legacy")]),
      testName: "text-reader",
    })
    const received: Buffer[] = []
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        messages: Array<{
          content: string | Array<{ image_url?: { url: string } }>
        }>
      }
      const content = body.messages.at(-1)?.content
      if (Array.isArray(content)) {
        const url = content.find((part) => part.image_url)?.image_url?.url ?? ""
        received.push(Buffer.from(url.split(",")[1], "base64"))
      }
      return Response.json({
        choices: [{ message: { content: JSON.stringify({
          message: "done",
          summary: "done",
          normalizedInstruction: "continue",
          intent: "image",
        }) } }],
      })
    })
    const adapter = createTextModelAdapter({ fetchImpl })
    const inputFor = (src: string) => ({
      userInstruction: "continue",
      context: {
        id: "resolver-context",
        createdAt: "2026-08-12T00:00:00.000Z",
        scope: "selection" as const,
        selectedNodeId: "resolver-image",
        sourceNode: {
          id: "resolver-image",
          kind: "image" as const,
          bounds: { x: 0, y: 0, w: 1, h: 1 },
          media: {
            referenceType: "url" as const,
            mediaType: "image" as const,
            src,
            mimeType: "image/png",
          },
          referenceIds: [],
        },
        annotations: [],
        connectedNodes: [],
        references: [],
      },
    })
    const config = {
      baseUrl: "https://example.test/v1",
      apiKey: "secret",
      model: "model",
    }

    await adapter.interpret(inputFor(fixture.privateUrl), config)
    await adapter.interpret(inputFor(fixture.legacyOnlyUrl), config)

    expect(received).toEqual([fixture.privateBytes, fixture.legacyOnlyBytes])
  })

  it("redacts a broken private storage junction", async () => {
    const dataRoot = await createBrokenAssetDataRoot("text-broken")
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(String(init?.body)).not.toContain(dataRoot)
      return Response.json({
        choices: [{ message: { content: JSON.stringify({
          message: "done",
          summary: "done",
          normalizedInstruction: "continue",
          intent: "conversation",
        }) } }],
      })
    })
    const adapter = createTextModelAdapter({ fetchImpl })

    await adapter.interpret(
      {
        userInstruction: "continue",
        context: {
          id: "broken-context",
          createdAt: "2026-08-12T00:00:00.000Z",
          scope: "selection",
          selectedNodeId: "broken-image",
          sourceNode: {
            id: "broken-image",
            kind: "image",
            bounds: { x: 0, y: 0, w: 1, h: 1 },
            media: {
              referenceType: "url",
              mediaType: "image",
              src: "/canvas-assets/missing.png",
              mimeType: "image/png",
            },
            referenceIds: [],
          },
          annotations: [],
          connectedNodes: [],
          references: [],
        },
      },
      { baseUrl: "https://example.test/v1", apiKey: "secret", model: "model" }
    )

    expect(fetchImpl).toHaveBeenCalledOnce()
  })

  it("sends UI references at high detail and requires an explicit visual analysis", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const requestBody = JSON.parse(String(init?.body)) as {
        messages: Array<{
          content: string | Array<{
            type: string
            text?: string
            image_url?: { url: string; detail: string }
          }>
        }>
      }
      const systemPrompt = String(requestBody.messages[0].content)
      expect(systemPrompt).toContain("【参考图分析】")
      expect(systemPrompt).toContain("current requested page type overrides")
      const content = requestBody.messages.at(-1)?.content
      expect(content).toEqual(expect.arrayContaining([
        {
          type: "image_url",
          image_url: {
            url: "https://example.test/login-reference.png",
            detail: "high",
          },
        },
      ]))
      return Response.json({
        choices: [{
          message: {
            content: JSON.stringify({
              message: "我会先拆解参考图，再生成登录页。",
              summary: "参考图风格的登录页",
              normalizedInstruction:
                "【参考图分析】薄荷绿渐变、角色插画与按钮栈。\n【UI 产品定义】登录页。\n【当前状态】未登录。\n【可见内容与顺序】标题、插画、登录按钮。\n【准确短文案】手机号登录。\n【设计系统】圆润年轻。\n【画布与可用性】750x1624。\n【禁止】首页。",
              intent: "image",
            }),
          },
        }],
      })
    })
    const adapter = createTextModelAdapter({ fetchImpl })

    await adapter.interpret(
      {
        userInstruction: "严格参考这张图生成记录排便 App 登录页，750x1624",
        context: {
          id: "context-ui-reference",
          createdAt: "2026-08-06T08:00:00.000Z",
          scope: "selection",
          selectedNodeId: "login-reference",
          sourceNode: {
            id: "login-reference",
            kind: "image",
            bounds: { x: 0, y: 0, w: 750, h: 1624 },
            media: {
              referenceType: "url",
              mediaType: "image",
              src: "https://example.test/login-reference.png",
            },
            referenceIds: [],
          },
          annotations: [],
          connectedNodes: [],
          references: [],
        },
      },
      {
        baseUrl: "https://text.example.com/v1",
        apiKey: "text-secret",
        model: "text-model",
      }
    )
  })

  it("does not expose the API key when the provider fails", async () => {
    const adapter = createTextModelAdapter({
      fetchImpl: vi.fn(async () => new Response("text-secret", { status: 401 })),
    })

    await expect(
      adapter.interpret(
        { userInstruction: "生成海报" },
        {
          baseUrl: "https://text.example.com/v1",
          apiKey: "text-secret",
          model: "text-model",
        }
      )
    ).rejects.toThrow("文字模型请求失败（HTTP 401）")
  })
})
