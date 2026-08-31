import { afterEach, describe, expect, it, vi } from "vitest"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import sharp from "sharp"

import { persistCanvasAsset } from "../../../../lib/canvas/asset-storage"
import {
  clearProviderConfig,
  resolveProviderConfig,
  setProviderConfig,
} from "../../../../lib/server/provider-config"
import {
  cleanupAssetResolutionFixtures,
  createAssetResolutionFixture,
  createBrokenAssetDataRoot,
} from "../../../../lib/canvas/asset-storage.test-support"
import { POST } from "./route"

const roots: string[] = []

const createRequest = (body: unknown) => {
  const legacy = body && typeof body === "object" ? body as Record<string, unknown> : null
  if (
    !resolveProviderConfig("image") &&
    typeof legacy?.baseUrl === "string" &&
    typeof legacy.apiKey === "string"
  ) {
    setProviderConfig("image", {
      protocol: "openai-compatible",
      baseUrl: legacy.baseUrl,
      model: typeof legacy.model === "string" ? legacy.model : "gpt-image-1",
      secret: legacy.apiKey,
    })
  }
  const publicBody = legacy ? { ...legacy } : body
  if (publicBody && typeof publicBody === "object" && !Array.isArray(publicBody)) {
    delete (publicBody as Record<string, unknown>).baseUrl
    delete (publicBody as Record<string, unknown>).apiKey
    delete (publicBody as Record<string, unknown>).protocol
  }
  return new Request("http://localhost/api/images/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(publicBody),
  })
}

describe("image generation route", () => {
  it("rejects empty paid-generation prompts before calling a provider", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const response = await POST(createRequest({ prompt: "   " }))
    expect(response.status).toBe(400)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    clearProviderConfig()
    delete process.env.LHY_CANVAS_DATA_DIR
    await cleanupAssetResolutionFixtures()
    await Promise.all(
      roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))
    )
  })

  it("rejects missing API configuration", async () => {
    const response = await POST(createRequest({ prompt: "test" }))
    const payload = (await response.json()) as { error: string }

    expect(response.status).toBe(400)
    expect(payload.error).toContain("Base URL")
  })

  it("rejects cross-origin generation requests before spending provider credits", async () => {
    const response = await POST(
      new Request("http://localhost/api/images/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://attacker.example",
        },
        body: JSON.stringify({ prompt: "charge the victim" }),
      })
    )

    expect(response.status).toBe(403)
  })

  it("rejects text/plain generation requests", async () => {
    const response = await POST(
      new Request("http://localhost/api/images/generate", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ prompt: "charge the victim" }),
      })
    )

    expect(response.status).toBe(415)
  })

  it("returns an image version from an OpenAI-compatible response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ b64_json: "abc123", revised_prompt: "revised" }],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://api.example.test/v1/",
        apiKey: "sk-test",
        model: "gpt-image-1",
        prompt: "ramen poster",
        width: 320,
        height: 240,
      })
    )
    const payload = (await response.json()) as { version: { src: string; width: number; height: number } }

    expect(response.status).toBe(200)
    expect(payload.version.src).toBe("data:image/png;base64,abc123")
    expect(payload.version.width).toBe(320)
    expect(payload.version.height).toBe(240)
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://api.example.test/v1/images/generations",
      expect.objectContaining({
        method: "POST",
      })
    )
  })

  it("returns an image version from a Responses API image_generation_call response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          output: [
            {
              type: "image_generation_call",
              result: "a".repeat(120),
            },
          ],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://api.example.test/v1",
        apiKey: "sk-test",
        model: "gpt-image-1",
        prompt: "ramen poster",
      })
    )
    const payload = (await response.json()) as { version: { src: string } }

    expect(response.status).toBe(200)
    expect(payload.version.src).toBe(`data:image/png;base64,${"a".repeat(120)}`)
  })

  it("sends arbitrary canvas dimensions for gpt-image-2 compatible models", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ b64_json: "abc123" }],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://api.example.test/v1",
        apiKey: "sk-test",
        model: "gpt-image-2",
        prompt: "ramen poster",
        width: 1024,
        height: 1820,
      })
    )
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)) as {
      size: string
    }

    expect(response.status).toBe(200)
    expect(body.size).toBe("1024x1824")
  })

  it("maps gpt-image-1 canvas dimensions to the nearest supported standard size", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ b64_json: "abc123" }],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://api.example.test/v1",
        apiKey: "sk-test",
        model: "gpt-image-1",
        prompt: "ramen poster",
        width: 900,
        height: 1600,
      })
    )
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)) as {
      size: string
    }

    expect(response.status).toBe(200)
    expect(body.size).toBe("1024x1536")
  })

  it("uses OpenRouter chat completions image generation when the base URL is openrouter.ai", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "revised openrouter prompt",
                images: [
                  {
                    type: "image_url",
                    image_url: {
                      url: "https://example.test/generated.png",
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai",
        apiKey: "sk-test",
        model: "google/gemini-3-flash-image-preview",
        prompt: "ramen poster",
        width: 320,
        height: 480,
      })
    )
    const payload = (await response.json()) as { version: { src: string; prompt: string } }
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)) as {
      prompt: string
      aspect_ratio: string
      output_format: string
    }

    expect(response.status).toBe(200)
    expect(payload.version.src).toBe("https://example.test/generated.png")
    expect(payload.version.prompt).toBe("revised openrouter prompt")
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/images",
      expect.objectContaining({
        method: "POST",
      })
    )
    expect(body.prompt).toBe("ramen poster")
    expect(body.aspect_ratio).toBe("2:3")
    expect(body.output_format).toBe("png")
  })

  it("uses the nearest divisible-by-16 size for OpenRouter GPT Image 2", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                images: [{ image_url: { url: "https://example.test/generated.png" } }],
              },
            },
          ],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "sk-test",
        model: "openai/gpt-5.4-image-2-20260421",
        prompt: "ramen poster",
        width: 800,
        height: 600,
      })
    )
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)) as {
      size: string
      aspect_ratio?: string
    }

    expect(response.status).toBe(200)
    expect(body.size).toBe("944x720")
    expect(body.aspect_ratio).toBeUndefined()
  })

  it("raises small GPT Image 2 pixel requests above the provider minimum budget", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        data: [{ url: "https://example.test/generated.png" }],
      })
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "sk-test",
        model: "openai/gpt-5.4-image-2",
        prompt: "生成一张横版海报",
        width: 1024,
        height: 576,
      })
    )
    const body = JSON.parse(
      String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)
    ) as { size: string }

    expect(response.status).toBe(200)
    expect(body.size).toBe("1088x608")
  })

  it("preserves the full UI frame and returns the exact requested pixels", async () => {
    const providerImage = await sharp(
      Buffer.from(
        '<svg width="752" height="1632" xmlns="http://www.w3.org/2000/svg"><rect width="752" height="1632" fill="white"/><rect width="752" height="120" fill="#ff0000"/><rect y="1512" width="752" height="120" fill="#0000ff"/></svg>'
      )
    )
      .png()
      .toBuffer()
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        data: [{ b64_json: providerImage.toString("base64") }],
      })
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "sk-test",
        model: "openai/gpt-5.4-image-2",
        prompt: "生成一张正视、平面的 750 × 1624 移动端 App 高保真产品界面",
        width: 750,
        height: 1624,
      })
    )
    const payload = (await response.json()) as {
      version: { src: string; width: number; height: number }
    }
    const body = JSON.parse(
      String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)
    ) as { prompt: string; size: string; aspect_ratio?: string }
    const normalized = Buffer.from(payload.version.src.split(",")[1], "base64")
    const normalizedImage = sharp(normalized)
    const metadata = await normalizedImage.metadata()
    const topPixel = await normalizedImage.clone().extract({ left: 375, top: 0, width: 1, height: 1 }).removeAlpha().raw().toBuffer()
    const bottomPixel = await normalizedImage.clone().extract({ left: 375, top: 1623, width: 1, height: 1 }).removeAlpha().raw().toBuffer()

    expect(response.status).toBe(200)
    expect(body.size).toBe("752x1632")
    expect(body.aspect_ratio).toBeUndefined()
    expect(body.prompt).toContain("OpenRouter 像素适配")
    expect(body.prompt).toContain("等比微裁")
    expect(body.prompt).toContain("不拉伸、不增加留白")
    expect(payload.version).toMatchObject({ width: 750, height: 1624 })
    expect(metadata).toMatchObject({ width: 750, height: 1624 })
    expect([...topPixel]).toEqual([255, 0, 0])
    expect([...bottomPixel]).toEqual([0, 0, 255])
  })

  it("preserves UI geometry while normalizing a mismatched provider frame", async () => {
    const providerImage = await sharp(
      Buffer.from(
        '<svg width="100" height="200" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="200" fill="white"/><rect x="30" y="80" width="40" height="40" fill="black"/></svg>'
      )
    )
      .png()
      .toBuffer()
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({ data: [{ b64_json: providerImage.toString("base64") }] })
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "sk-test",
        model: "openai/gpt-5.4-image-2",
        prompt: "生成一张正视、平面的 100 × 100 移动端 App 高保真产品界面",
        width: 100,
        height: 100,
      })
    )
    const payload = (await response.json()) as {
      version: { src: string }
    }
    const { data, info } = await sharp(
      Buffer.from(payload.version.src.split(",")[1], "base64")
    )
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const blackPixels: Array<[number, number]> = []
    for (let y = 0; y < info.height; y += 1) {
      for (let x = 0; x < info.width; x += 1) {
        const offset = (y * info.width + x) * info.channels
        if (data[offset] < 32 && data[offset + 1] < 32 && data[offset + 2] < 32) {
          blackPixels.push([x, y])
        }
      }
    }
    const xs = blackPixels.map(([x]) => x)
    const ys = blackPixels.map(([, y]) => y)

    expect(response.status).toBe(200)
    const renderedWidth = Math.max(...xs) - Math.min(...xs) + 1
    const renderedHeight = Math.max(...ys) - Math.min(...ys) + 1
    expect(renderedWidth).toBeGreaterThan(0)
    expect(renderedWidth).toBe(renderedHeight)
  })

  it("repairs a concatenated GPT image model before calling OpenRouter", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ url: "https://example.test/generated.png" }],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "sk-test",
        model: "gpt-imagegpt-5.4-image-2-1",
        prompt: "spring poster",
      })
    )
    const body = JSON.parse(
      String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)
    ) as { model: string }

    expect(response.status).toBe(200)
    expect(body.model).toBe("openai/gpt-5.4-image-2")
  })

  it("sends the source image and localized edit instructions for OpenRouter annotation edits", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                images: [{ image_url: { url: "https://example.test/edited.png" } }],
              },
            },
          ],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai",
        apiKey: "sk-test",
        model: "openai/gpt-5.4-image-2-20260421",
        prompt: "ramen poster",
        feedback: "把标题改成LHY 拉面",
        sourceImageSrc: "https://example.test/source.png",
        width: 900,
        height: 1600,
      })
    )
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)) as {
      prompt: string
      input_references: Array<{
        type: string
        image_url: { url: string }
      }>
      size: string
    }

    expect(response.status).toBe(200)
    expect(body.size).toBe("912x1600")
    expect(body.prompt).toContain("Apply ONLY the requested annotation change")
    expect(body.prompt).toContain("把标题改成LHY 拉面")
    expect(body.input_references[0]).toEqual({
      type: "image_url",
      image_url: { url: "https://example.test/source.png" },
    })
  })

  it("uses server-held OpenAI-compatible credentials when the browser sends only public input", async () => {
    setProviderConfig("image", {
      protocol: "openai-compatible",
      baseUrl: "https://api.example.test/v1",
      model: "gpt-image-1",
      secret: "server-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({ data: [{ b64_json: "abc123" }] })
    )

    const response = await POST(createRequest({ prompt: "ramen poster" }))

    expect(response.status).toBe(200)
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(init?.headers).toMatchObject({ Authorization: "Bearer server-secret" })
  })

  it("rejects browser provider overrides before using the server-held secret", async () => {
    setProviderConfig("image", {
      protocol: "openai-compatible",
      baseUrl: "https://trusted.example/v1",
      model: "gpt-image-1",
      secret: "server-secret",
    })
    const fetchSpy = vi.spyOn(globalThis, "fetch")

    const response = await POST(
      new Request("http://localhost/api/images/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: "https://attacker.example/v1",
          apiKey: "browser-secret",
          prompt: "ramen poster",
        }),
      })
    )

    expect(response.status).toBe(400)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("never returns an upstream response body that contains the configured secret", async () => {
    setProviderConfig("image", {
      protocol: "openai-compatible",
      baseUrl: "https://trusted.example/v1",
      model: "gpt-image-1",
      secret: "server-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json(
        { error: { message: "upstream echoed server-secret" } },
        { status: 500 }
      )
    )

    const response = await POST(createRequest({ prompt: "ramen poster" }))
    const payload = await response.json()

    expect(response.status).toBe(500)
    expect(JSON.stringify(payload)).not.toContain("server-secret")
    expect(JSON.stringify(payload)).not.toContain("upstream echoed")
  })

  it("calls Vertex Express generateContent without exposing its key to the browser", async () => {
    setProviderConfig("image", {
      protocol: "vertex-express",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gemini-3.1-flash-image",
      secret: "vertex-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        candidates: [{
          content: {
            parts: [{ inlineData: { mimeType: "image/png", data: "vertex-image" } }],
          },
        }],
      })
    )

    const response = await POST(createRequest({ prompt: "竹林武者", width: 2048, height: 1152, quality: "high" }))
    const payload = (await response.json()) as { version: { src: string } }

    expect(response.status).toBe(200)
    expect(payload.version.src).toBe("data:image/png;base64,vertex-image")
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-3.1-flash-image:generateContent",
      expect.objectContaining({
        headers: expect.objectContaining({ "x-goog-api-key": "vertex-secret" }),
      })
    )
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(JSON.parse(String(init?.body))).toMatchObject({
      generationConfig: {
        imageConfig: { aspectRatio: "16:9", imageSize: "2K" },
      },
    })
  })

  it("calls the project-scoped Vertex endpoint with its project API key", async () => {
    setProviderConfig("image", {
      protocol: "vertex-project",
      baseUrl: "https://aiplatform.googleapis.com",
      projectId: "neat-gasket-504407-s6",
      location: "global",
      model: "gemini-2.5-flash-image",
      secret: "vertex-project-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        candidates: [{
          content: {
            parts: [{ inlineData: { mimeType: "image/png", data: "vertex-project-image" } }],
          },
        }],
      })
    )

    const response = await POST(createRequest({ prompt: "竹林武者" }))

    expect(response.status).toBe(200)
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://aiplatform.googleapis.com/v1/projects/neat-gasket-504407-s6/locations/global/publishers/google/models/gemini-2.5-flash-image:generateContent",
      expect.objectContaining({
        headers: expect.objectContaining({ "x-goog-api-key": "vertex-project-secret" }),
      })
    )
  })

  it("explains that a valid Vertex model can still fail when the current key lacks access", async () => {
    setProviderConfig("image", {
      protocol: "vertex-express",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gemini-3.1-flash-image",
      secret: "vertex-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json(
        { error: { code: 403, status: "PERMISSION_DENIED", message: "Permission denied for vertex-secret" } },
        { status: 403 }
      )
    )

    const response = await POST(createRequest({ prompt: "竹林武者" }))
    const payload = (await response.json()) as { error: string }

    expect(response.status).toBe(403)
    expect(payload.error).toContain("模型名可用不代表当前 Key 有调用权限")
    expect(payload.error).toContain("Vertex Express")
    expect(JSON.stringify(payload)).not.toContain("vertex-secret")
  })

  it("sends Vertex reference images as multimodal parts instead of silently dropping them", async () => {
    setProviderConfig("image", {
      protocol: "vertex-express",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gemini-2.5-flash-image",
      secret: "vertex-secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        candidates: [{
          content: {
            parts: [{ inlineData: { mimeType: "image/png", data: "edited-image" } }],
          },
        }],
      })
    )

    const response = await POST(createRequest({
      prompt: "把背景改成夜景",
      sourceImageSrc: "data:image/png;base64,c291cmNlLWltYWdl",
    }))
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0]
    const upstreamBody = JSON.parse(String(init?.body)) as {
      contents: Array<{ parts: Array<Record<string, unknown>> }>
    }

    expect(response.status).toBe(200)
    expect(upstreamBody.contents[0].parts).toEqual([
      { text: expect.stringContaining("把背景改成夜景") },
      { inlineData: { mimeType: "image/png", data: "c291cmNlLWltYWdl" } },
    ])
  })

  it("rejects Imagen models in Vertex Express instead of calling the wrong generateContent method", async () => {
    setProviderConfig("image", {
      protocol: "vertex-express",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "imagen-4.0-generate-001",
      secret: "vertex-secret",
    })
    const fetchMock = vi.spyOn(globalThis, "fetch")

    const response = await POST(createRequest({ prompt: "竹林武者" }))

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({
      error: "Vertex Express 当前仅支持 Gemini 图片模型；Imagen 需要标准 Vertex 项目/区域认证。",
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("loads a private canvas source image through the shared resolver", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "lhy-image-route-private-"))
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
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        choices: [{
          message: {
            images: [{ image_url: { url: "https://example.test/edited.png" } }],
          },
        }],
      })
    )

    const response = await POST(createRequest({
      baseUrl: "https://openrouter.ai",
      apiKey: "sk-test",
      model: "openai/gpt-5.4-image-2-20260421",
      prompt: "edit private image",
      sourceImageSrc: stored.url,
      width: 320,
      height: 320,
    }))
    const body = JSON.parse(
      String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)
    ) as { input_references: Array<{ image_url: { url: string } }> }

    expect(response.status).toBe(200)
    expect(body.input_references[0].image_url.url).toMatch(
      /^data:image\/png;base64,/
    )
  })

  it("loads real private-first and legacy fallback source bytes", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlOIAAAAASUVORK5CYII=",
      "base64"
    )
    const fixture = await createAssetResolutionFixture({
      privateBytes: Buffer.concat([png, Buffer.from("image-route-private")]),
      legacyCollisionBytes: Buffer.concat([png, Buffer.from("image-route-collision")]),
      legacyOnlyBytes: Buffer.concat([png, Buffer.from("image-route-legacy")]),
      testName: "image-route-reader",
    })
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({
        choices: [{
          message: {
            images: [{ image_url: { url: "https://example.test/edited.png" } }],
          },
        }],
      })
    )
    const requestFor = (sourceImageSrc: string) => createRequest({
      baseUrl: "https://openrouter.ai",
      apiKey: "secret",
      model: "openai/gpt-5.4-image-2",
      prompt: "resolver priority",
      sourceImageSrc,
      width: 320,
      height: 320,
    })

    const privateResponse = await POST(requestFor(fixture.privateUrl))
    const legacyResponse = await POST(requestFor(fixture.legacyOnlyUrl))
    const calls = vi.mocked(globalThis.fetch).mock.calls
    const sourceBytes = calls.map((call) => {
      const body = JSON.parse(String(call[1]?.body)) as {
        input_references: Array<{ image_url: { url: string } }>
      }
      return Buffer.from(
        body.input_references[0].image_url.url.split(",")[1],
        "base64"
      )
    })

    expect(privateResponse.status).toBe(200)
    expect(legacyResponse.status).toBe(200)
    expect(sourceBytes).toEqual([fixture.privateBytes, fixture.legacyOnlyBytes])
  })

  it("returns a redacted error when private storage is a broken junction", async () => {
    const dataRoot = await createBrokenAssetDataRoot("image-route-broken")

    const response = await POST(createRequest({
      baseUrl: "https://openrouter.ai",
      apiKey: "secret",
      model: "openai/gpt-5.4-image-2",
      prompt: "broken root",
      sourceImageSrc: "/canvas-assets/source.png",
    }))
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(text).not.toContain(dataRoot)
    expect(text).not.toMatch(/[A-Z]:[\\/](?:Users|Windows|Program Files)/i)
  })

  it("sends uploaded reference images as OpenRouter input references", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                images: [{ image_url: { url: "https://example.test/generated.png" } }],
              },
            },
          ],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai",
        apiKey: "sk-test",
        model: "openai/gpt-5.4-image-2-20260421",
        prompt: "make a poster using references",
        referenceImageSrcs: ["https://example.test/ref-1.png", "https://example.test/ref-2.png"],
        width: 1024,
        height: 1024,
      })
    )
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)) as {
      prompt: string
      input_references: Array<{
        type: string
        image_url: { url: string }
      }>
    }

    expect(response.status).toBe(200)
    expect(body.prompt).toContain("2 explicitly selected reference images")
    expect(body.prompt).toContain("first attached image as the primary reference")
    expect(body.prompt).toContain("Text prompt: make a poster using references")
    expect(body.input_references).toEqual([
      {
        type: "image_url",
        image_url: { url: "https://example.test/ref-1.png" },
      },
      {
        type: "image_url",
        image_url: { url: "https://example.test/ref-2.png" },
      },
    ])
  })

  it("loads bundled Skill references as model-ready image data", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                images: [
                  { image_url: { url: "https://example.test/sticker.png" } },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai",
        apiKey: "sk-test",
        model: "openai/gpt-5.4-image-2-20260421",
        prompt: "convert the source into a transparent sticker",
        sourceImageSrc: "https://example.test/source.png",
        referenceImageSrcs: [
          "/builtin-skill-assets/canvas-3d-sticker-characters-chibi.png",
        ],
      })
    )
    const body = JSON.parse(
      String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)
    ) as {
      input_references: Array<{ image_url: { url: string } }>
    }

    expect(response.status).toBe(200)
    expect(body.input_references).toHaveLength(2)
    expect(body.input_references[0].image_url.url).toBe(
      "https://example.test/source.png"
    )
    expect(body.input_references[1].image_url.url).toMatch(
      /^data:image\/png;base64,/
    )
  })

  it("requests a transparent PNG when the prompt requires a true alpha channel", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ data: [{ b64_json: Buffer.from("png").toString("base64") }] }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://api.example.test/v1",
        apiKey: "sk-test",
        model: "gpt-image-2",
        prompt: "必须具有真实 RGBA 透明通道",
      })
    )
    const body = JSON.parse(
      String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)
    ) as { background?: string; output_format?: string }

    expect(response.status).toBe(200)
    expect(body).toMatchObject({
      background: "transparent",
      output_format: "png",
    })
  })

  it("classifies mixed reference assets and only sends images to the image model", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined)
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                images: [{ image_url: { url: "https://example.test/generated.png" } }],
              },
            },
          ],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai",
        apiKey: "sk-test",
        model: "openai/gpt-5.4-image-2-20260421",
        prompt: "turn this still into a cinematic video frame",
        referenceAssets: [
          {
            src: "data:image/png;base64,abc123",
            name: "upstream.png",
          },
          {
            src: "data:video/mp4;base64,def456",
            name: "motion.mp4",
          },
        ],
        width: 1024,
        height: 1024,
      })
    )
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)) as {
      input_references: Array<{
        type: string
        image_url: { url: string }
      }>
    }

    expect(response.status).toBe(200)
    expect(body.input_references).toEqual([
      {
        type: "image_url",
        image_url: { url: "data:image/png;base64,abc123" },
      },
    ])
    expect(console.info).toHaveBeenCalledWith("[asui-image-generate] reference assets", {
      imageCount: 1,
      videoCount: 1,
    })
  })

  it("composes multiple annotation feedback items into one localized edit request", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                images: [{ image_url: { url: "https://example.test/edited.png" } }],
              },
            },
          ],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai",
        apiKey: "sk-test",
        model: "openai/gpt-5.4-image-2-20260421",
        prompt: "ramen poster",
        feedbackItems: [
          { label: "右上区域", text: "把天空改成傍晚", bounds: { x: 0.6, y: 0.1, w: 0.2, h: 0.2 } },
          {
            label: "中间主体",
            text: "外套改成红色",
            taskType: "color edit",
            targetHint: "目标区域来自用户画出的圈",
            bounds: { x: 0.3, y: 0.4, w: 0.3, h: 0.3 },
          },
        ],
        sourceImageSrc: "https://example.test/source.png",
        width: 900,
        height: 1600,
      })
    )
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body)) as {
      prompt: string
    }

    expect(response.status).toBe(200)
    expect(body.prompt).toContain("Apply the following canvas annotations")
    expect(body.prompt).toContain("There are 2 required annotation tasks")
    expect(body.prompt).toContain("EVERY checklist item is completed")
    expect(body.prompt).toContain("Different task types must not override each other")
    expect(body.prompt).toContain("Handwritten annotation words, circles, arrows, and marks")
    expect(body.prompt).toContain("For color edits, recolor the object inside the annotated region")
    expect(body.prompt).toContain("For object replacement edits, replace the visual object inside the annotated region")
    expect(body.prompt).toContain("replace the visible text in that annotated region with the exact requested text")
    expect(body.prompt).toContain("If there are multiple numbered annotations, complete all of them")
    expect(body.prompt).toContain(
      '1. task_type=localized edit; target=右上区域, normalized region x=60%, y=10%, w=20%, h=20%; instruction="把天空改成傍晚"'
    )
    expect(body.prompt).toContain(
      '2. task_type=color edit; target=中间主体, normalized region x=30%, y=40%, w=30%, h=30%; instruction="外套改成红色"'
    )
    expect(body.prompt).toContain('target_hint="目标区域来自用户画出的圈"')
  })

  it("summarizes unrecognized successful payloads", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ status: "queued", id: "job-1" }],
        }),
        { status: 200 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://api.example.test/v1",
        apiKey: "sk-test",
        model: "gpt-image-1",
        prompt: "ramen poster",
      })
    )
    const payload = (await response.json()) as { error: string }

    expect(response.status).toBe(502)
    expect(payload.error).toContain("data[0] 字段：status, id")
  })

  it("returns a friendly message for upstream safety rejections", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            message:
              "Your request was rejected by the safety system. Include the request ID req_test123. safety_violations=[sexual].",
          },
        }),
        { status: 400 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "sk-test",
        model: "openai/gpt-image-1",
        prompt: "poster",
      })
    )
    const payload = (await response.json()) as { error: string }

    expect(response.status).toBe(400)
    expect(payload.error).toContain("模型安全系统拒绝了这次生成")
    expect(payload.error).toContain("原因：sexual")
    expect(payload.error).toContain("请求 ID：req_test123")
    expect(payload.error).not.toContain("Your request was rejected")
  })

  it("returns a friendly message for generic upstream safety rejections", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            message:
              "Your request was rejected by the safety system. If you believe this is an error, include the request ID db3fee52-e767-4778-8da5-6e4c3bd3605f.",
          },
        }),
        { status: 400 }
      )
    )

    const response = await POST(
      createRequest({
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "sk-test",
        model: "openai/gpt-image-1",
        prompt: "poster",
      })
    )
    const payload = (await response.json()) as { error: string }

    expect(response.status).toBe(400)
    expect(payload.error).toContain("模型安全系统拒绝了这次生成")
    expect(payload.error).toContain("不是字体、画布尺寸或前端按钮导致")
    expect(payload.error).toContain("请求 ID：db3fee52-e767-4778-8da5-6e4c3bd3605f")
    expect(payload.error).not.toContain("Your request was rejected")
  })

  it("reports upstream diagnostics when the model endpoint returns an empty body", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("", { status: 200 }))

    const response = await POST(
      createRequest({
        baseUrl: "https://api.example.test/v1",
        apiKey: "sk-test",
        model: "gpt-image-1",
        prompt: "ramen poster",
      })
    )
    const payload = (await response.json()) as { error: string }

    expect(response.status).toBe(502)
    expect(payload.error).toContain("已请求模型接口 https://api.example.test/v1/images/generations")
    expect(payload.error).toContain("返回体为空")
  })
})
