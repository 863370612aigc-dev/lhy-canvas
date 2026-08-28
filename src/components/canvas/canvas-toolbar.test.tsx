/** @vitest-environment jsdom */

import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CanvasApiConfigDialog } from "./canvas-toolbar"
import { clearApiConfig, readApiConfigFromSession } from "@/lib/canvas/api-config"
import { readModelCatalogFromSession, saveModelCatalogToSession } from "@/lib/canvas/model-catalog"

const originalFetch = globalThis.fetch

beforeEach(() => {
  clearApiConfig()
  window.sessionStorage.clear()
  window.localStorage.clear()
})

afterEach(() => {
  cleanup()
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

async function openDialog(agentEnabled?: boolean) {
  render(<CanvasApiConfigDialog agentEnabled={agentEnabled} />)
  act(() => window.dispatchEvent(new Event("asui:open-api-config")))
  return screen.findByRole("dialog", { name: "API 配置" })
}

function providerAwareFetch(
  modelResponse: Response = Response.json({ models: ["openai/gpt-image-1", "vendor/mystery"], discovery: "remote" })
) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === "/api/provider-config" && !init?.method) {
      return Response.json([])
    }
    if (url === "/api/provider-connections" && !init?.method) {
      return Response.json({ connections: [], activeBySlot: {} })
    }
    if (url === "/api/provider-connections" && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as {
        id?: string
        name: string
        slot: "text" | "image" | "video"
        protocol: "openai-compatible" | "anthropic" | "vertex-express"
        baseUrl: string
        model: string
        secret: string
      }
      return Response.json({
        id: body.id ?? "33333333-3333-4333-8333-333333333333",
        name: body.name,
        slot: body.slot,
        protocol: body.protocol,
        baseUrl: body.baseUrl.replace(/\/$/, ""),
        model: body.model,
        configured: Boolean(body.secret),
        createdAt: "2026-08-27T00:00:00.000Z",
        updatedAt: "2026-08-27T00:00:00.000Z",
      })
    }
    if (url === "/api/models") return modelResponse.clone()
    throw new Error(`Unexpected fetch: ${url}`)
  })
}

type ConnectionMetadata = {
  id: string
  name: string
  slot: "text" | "image" | "video"
  protocol: "openai-compatible" | "anthropic" | "vertex-express"
  baseUrl: string
  model: string
  configured: boolean
  createdAt: string
  updatedAt: string
}

function providerWorkbenchFetch(initial: ConnectionMetadata[], activeImageId?: string) {
  let connections = [...initial]
  let activeBySlot: Record<string, string> = activeImageId ? { image: activeImageId } : {}
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === "/api/provider-config" && !init?.method) return Response.json([])
    if (url === "/api/provider-connections" && !init?.method) {
      return Response.json({ connections, activeBySlot })
    }
    if (url === "/api/provider-connections" && init?.method === "PATCH") {
      const body = JSON.parse(String(init.body)) as { slot: string; connectionId: string }
      activeBySlot = { ...activeBySlot, [body.slot]: body.connectionId }
      return Response.json(connections.find((connection) => connection.id === body.connectionId))
    }
    if (url === "/api/provider-connections" && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as Omit<ConnectionMetadata, "configured" | "createdAt" | "updatedAt"> & { secret: string }
      const now = "2026-08-27T00:00:00.000Z"
      const connection: ConnectionMetadata = {
        id: body.id || "33333333-3333-4333-8333-333333333333",
        name: body.name,
        slot: body.slot,
        protocol: body.protocol,
        baseUrl: body.baseUrl,
        model: body.model,
        configured: Boolean(body.secret),
        createdAt: now,
        updatedAt: now,
      }
      connections = [...connections.filter((item) => item.id !== connection.id), connection]
      activeBySlot = { ...activeBySlot, [connection.slot]: connection.id }
      return Response.json(connection)
    }
    if (url === "/api/models") {
      return Response.json({ models: ["gemini-3.1-flash-image"], discovery: "remote" })
    }
    throw new Error(`Unexpected fetch: ${url}`)
  })
}

describe("CanvasApiConfigDialog model catalog", () => {
  it("shows multiple image connections and activates one without overwriting its fields", async () => {
    const user = userEvent.setup()
    const google: ConnectionMetadata = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Google AI Studio 图片",
      slot: "image",
      protocol: "openai-compatible",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: "gemini-3.1-flash-image",
      configured: true,
      createdAt: "2026-08-27T00:00:00.000Z",
      updatedAt: "2026-08-27T00:00:00.000Z",
    }
    const openRouter: ConnectionMetadata = {
      ...google,
      id: "22222222-2222-4222-8222-222222222222",
      name: "OpenRouter 图片",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "openai/gpt-5.4-image-2",
    }
    const fetchMock = providerWorkbenchFetch([google, openRouter], openRouter.id)
    globalThis.fetch = fetchMock

    await openDialog()
    expect(screen.getByRole("region", { name: "图片生成连接" })).toBeTruthy()
    expect(screen.getByRole("button", { name: /Google AI Studio 图片/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: /OpenRouter 图片/ })).toBeTruthy()

    await user.click(screen.getByRole("button", { name: /Google AI Studio 图片/ }))
    await waitFor(() => {
      expect((screen.getByLabelText("图片生成 Base URL") as HTMLInputElement).value).toBe(
        "https://generativelanguage.googleapis.com/v1beta/openai"
      )
      expect((screen.getByLabelText("图片生成模型名") as HTMLInputElement).value).toBe("gemini-3.1-flash-image")
    })
    expect(fetchMock).toHaveBeenCalledWith("/api/provider-connections", expect.objectContaining({ method: "PATCH" }))
  })

  it("starts a real new connection draft and applies the Google AI Studio preset without gpt-image-1", async () => {
    const user = userEvent.setup()
    const fetchMock = providerWorkbenchFetch([])
    globalThis.fetch = fetchMock

    await openDialog()
    await user.click(screen.getByRole("button", { name: "新建图片生成连接" }))
    const connectionName = screen.getByLabelText("连接名称") as HTMLInputElement
    expect(connectionName.value).toBe("新建图片生成连接")
    expect((screen.getByLabelText("图片生成 Base URL") as HTMLInputElement).value).toBe("")
    expect((screen.getByLabelText("图片生成模型名") as HTMLInputElement).value).toBe("")

    const provider = screen.getByRole("combobox", { name: "服务商 / 接口协议" })
    await user.click(provider)
    await user.click(screen.getByRole("option", { name: /Google AI Studio \/ Gemini API/ }))
    expect((screen.getByLabelText("图片生成 Base URL") as HTMLInputElement).value).toBe(
      "https://generativelanguage.googleapis.com/v1beta/openai"
    )
    expect((screen.getByLabelText("图片生成模型名") as HTMLInputElement).value).toBe("gemini-2.5-flash-image")
    expect((screen.getByLabelText("图片生成模型名") as HTMLInputElement).value).not.toBe("gpt-image-1")

    await user.type(screen.getByLabelText("图片生成 API Key"), "gemini-secret")
    await user.click(screen.getByRole("button", { name: "保存并启用连接" }))
    expect(fetchMock).toHaveBeenCalledWith("/api/provider-connections", expect.objectContaining({ method: "POST" }))
  })

  it("shows explicit project fields for a project-scoped Vertex connection", async () => {
    const user = userEvent.setup()
    const fetchMock = providerWorkbenchFetch([])
    globalThis.fetch = fetchMock

    await openDialog()
    await user.click(screen.getByRole("button", { name: "新建图片生成连接" }))
    await user.click(screen.getByRole("combobox", { name: "服务商 / 接口协议" }))
    await user.click(screen.getByRole("option", { name: /Google Vertex（项目 API Key）/ }))

    expect((screen.getByLabelText("Vertex Project ID") as HTMLInputElement).value).toBe("")
    expect((screen.getByLabelText("Vertex Location") as HTMLInputElement).value).toBe("global")
    expect((screen.getByLabelText("图片生成 Base URL") as HTMLInputElement).value).toBe(
      "https://aiplatform.googleapis.com",
    )

    await user.type(screen.getByLabelText("Vertex Project ID"), "neat-gasket-504407-s6")
    await user.type(screen.getByLabelText("图片生成 API Key"), "vertex-project-secret")
    await user.click(screen.getByRole("button", { name: "保存并启用连接" }))

    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/provider-connections" && init?.method === "POST")
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      protocol: "vertex-project",
      projectId: "neat-gasket-504407-s6",
      location: "global",
    })
  })
  it("shows one provider-labelled video directory and routes configuration to the chosen vendor", async () => {
    const user = userEvent.setup()
    globalThis.fetch = providerAwareFetch()
    await openDialog()
    await user.click(screen.getByRole("tab", { name: "视频生成" }))

    expect(screen.getByRole("region", { name: "统一视频模型目录" })).toBeTruthy()
    expect(screen.getByText("Google Veo")).toBeTruthy()
    expect(screen.getByText("火山 Seedance")).toBeTruthy()
    expect(screen.getByText("MiniMax Hailuo")).toBeTruthy()
    expect(screen.getByText("阿里 Wan")).toBeTruthy()
    expect(screen.getAllByText("Kling").length).toBeGreaterThan(0)
    await user.click(screen.getByRole("button", { name: "配置 MiniMax Hailuo" }))
    expect((screen.getByLabelText("视频生成 Base URL") as HTMLInputElement).value).toBe("https://api.minimax.io/v1")
    expect((screen.getByLabelText("视频生成模型名") as HTMLInputElement).value).toBe("MiniMax-Hailuo-2.3")
  })

  it("keeps the dialog open and shows a success state after saving configuration", async () => {
    const user = userEvent.setup()
    globalThis.fetch = providerAwareFetch()
    await openDialog()

    await user.clear(screen.getByLabelText("图片生成 Base URL"))
    await user.type(screen.getByLabelText("图片生成 Base URL"), "https://provider.example/v1")
    await user.type(screen.getByLabelText("图片生成 API Key"), "secret-key")
    await user.type(screen.getByLabelText("图片生成模型名"), "image-model")
    await user.click(screen.getByRole("button", { name: "保存并启用连接" }))

    expect(screen.getByRole("dialog", { name: "API 配置" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "已保存" })).toBeTruthy()
    expect(screen.getByText("已保存并启用；尚未检测模型接口，请点击“拉取模型”更新目录。"))
      .toBeTruthy()
    expect(screen.getByRole("button", { name: "拉取模型" })).toBeTruthy()
  })

  it("supports dark protocol selection and toggles API key visibility", async () => {
    const user = userEvent.setup()
    globalThis.fetch = providerAwareFetch()
    await openDialog()

    const protocol = screen.getByRole("combobox", { name: "服务商 / 接口协议" })
    await user.click(protocol)
    expect(screen.getByRole("option", { name: "Google Vertex Express" })).toBeTruthy()
    expect(screen.getByRole("listbox", { name: "服务商 / 接口协议" }).className).toContain("dark-select")

    const key = screen.getByLabelText("图片生成 API Key")
    await user.type(key, "secret-key")
    await user.click(screen.getByRole("button", { name: "显示 API Key" }))
    expect((screen.getByLabelText("图片生成 API Key") as HTMLInputElement).type).toBe("text")
    await user.click(screen.getByRole("button", { name: "隐藏 API Key" }))
    expect((screen.getByLabelText("图片生成 API Key") as HTMLInputElement).type).toBe("password")
  })

  it("keeps a custom provider draft when delayed server metadata returns", async () => {
    const user = userEvent.setup()
    const pendingMetadata: Array<(response: Response) => void> = []
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== "/api/provider-config" || init?.method) {
        throw new Error(`Unexpected fetch: ${String(input)}`)
      }
      return new Promise<Response>((resolve) => pendingMetadata.push(resolve))
    })

    await openDialog()
    await waitFor(() => expect(pendingMetadata).toHaveLength(2))

    const protocol = screen.getByRole("combobox", { name: "服务商 / 接口协议" })
    await user.click(protocol)
    await user.click(screen.getByRole("option", { name: /Google Vertex Express/ }))
    await user.click(protocol)
    await user.click(screen.getByRole("option", { name: /自定义接口/ }))
    await user.type(screen.getByLabelText("图片生成 Base URL"), "https://custom.example/v1")

    await act(async () => {
      for (const resolve of pendingMetadata) {
        resolve(Response.json([{
          slot: "image",
          protocol: "vertex-express",
          baseUrl: "https://aiplatform.googleapis.com",
          model: "gemini-3.1-flash-image",
          configured: true,
        }]))
      }
    })

    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "服务商 / 接口协议" }).textContent).toContain("自定义接口")
      expect((screen.getByLabelText("图片生成 Base URL") as HTMLInputElement).value).toBe("https://custom.example/v1")
    })
  })

  it("pulls raw model ids through the server and shows guessed modality checkboxes", async () => {
    const user = userEvent.setup()
    const fetchMock = providerAwareFetch()
    globalThis.fetch = fetchMock
    await openDialog()

    await user.clear(screen.getByLabelText("图片生成 Base URL"))
    await user.type(screen.getByLabelText("图片生成 Base URL"), "https://provider.example/v1")
    await user.type(screen.getByLabelText("图片生成 API Key"), "secret-key")
    await user.click(screen.getByRole("button", { name: "拉取模型" }))

    await screen.findByText("openai/gpt-image-1")
    expect((screen.getByLabelText("图片生成 API Key") as HTMLInputElement).value).toBe("")
    expect(screen.getByText("vendor/mystery")).toBeTruthy()
    expect(screen.getByRole("checkbox", { name: "openai/gpt-image-1 图片模型" }).getAttribute("aria-checked")).toBe("true")
    expect(screen.getByRole("checkbox", { name: "vendor/mystery 图片模型" }).getAttribute("aria-checked")).toBe("false")
    expect(screen.getAllByText("名称推测").length).toBe(2)
    expect(fetchMock).toHaveBeenCalledWith("/api/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slot: "image",
        protocol: "openai-compatible",
      }),
    })
    const secretsSent = fetchMock.mock.calls.flatMap(([url, init]) => {
      if (String(url) !== "/api/provider-connections" || init?.method !== "POST") return []
      return [(JSON.parse(String(init.body)) as { secret: string }).secret]
    })
    expect(secretsSent).toEqual(["secret-key"])
  })

  it("trusts the curated Vertex catalog after the connection is verified", async () => {
    const user = userEvent.setup()
    globalThis.fetch = providerAwareFetch(Response.json({
      models: ["gemini-3.1-flash-image", "gemini-4-flash-image"],
      discovery: "verified",
    }))
    await openDialog()

    const protocol = screen.getByRole("combobox", { name: "服务商 / 接口协议" })
    await user.click(protocol)
    await user.click(screen.getByRole("option", { name: /Google Vertex Express/ }))
    await user.type(screen.getByLabelText("图片生成 API Key"), "vertex-secret")
    await user.click(screen.getByRole("button", { name: "拉取模型" }))

    await screen.findByText("gemini-4-flash-image")
    expect(screen.getByText(/Vertex Express 接口检测成功/)).toBeTruthy()
    expect(readModelCatalogFromSession()).toContainEqual(expect.objectContaining({
      id: "gemini-4-flash-image",
      modalities: ["image"],
      confirmed: true,
    }))
  })

  it("blocks a save that cannot run and names every problem at once", async () => {
    const user = userEvent.setup()
    globalThis.fetch = providerAwareFetch()
    await openDialog()

    await user.clear(screen.getByLabelText("图片生成 Base URL"))
    await user.clear(screen.getByLabelText("图片生成模型名"))
    await user.click(screen.getByRole("button", { name: "保存并启用连接" }))

    const issues = screen.getByRole("list", { name: "配置检查结果" })
    expect(issues.querySelectorAll("li").length).toBeGreaterThanOrEqual(2)
    expect(screen.getByRole("status", { name: "请填写 Base URL" })).toBeTruthy()
    expect(screen.getByRole("status", { name: "请填写模型名称" })).toBeTruthy()
    // Nothing reached the server, so no configuration was stored.
    const configPosts = (globalThis.fetch as ReturnType<typeof providerAwareFetch>).mock.calls
      .filter(([url, init]) => String(url) === "/api/provider-connections" && init?.method === "POST")
    expect(configPosts).toHaveLength(0)
  })

  it("saves an explicit manual classification and lets a confirmed model become the default", async () => {
    const user = userEvent.setup()
    globalThis.fetch = providerAwareFetch()
    await openDialog()

    await user.clear(screen.getByLabelText("图片生成 Base URL"))
    await user.type(screen.getByLabelText("图片生成 Base URL"), "https://provider.example/v1/")
    await user.click(screen.getByRole("button", { name: "拉取模型" }))
    await screen.findByText("vendor/mystery")

    await user.click(screen.getByRole("checkbox", { name: "vendor/mystery 图片模型" }))
    await user.click(screen.getByRole("button", { name: "确认 vendor/mystery 分类" }))
    await user.click(screen.getByRole("button", { name: "设为默认模型 vendor/mystery" }))
    await user.click(screen.getByRole("button", { name: "保存并启用连接" }))

    expect(readModelCatalogFromSession()).toContainEqual(expect.objectContaining({
      id: "vendor/mystery",
      baseUrl: "https://provider.example/v1",
      modalities: ["image"],
      confirmed: true,
    }))
    expect(readApiConfigFromSession().model).toBe("vendor/mystery")
  })

  it("keeps proxy errors actionable and does not replace the current catalog", async () => {
    const user = userEvent.setup()
    globalThis.fetch = providerAwareFetch(
      Response.json({ error: "模型服务拒绝了请求，请检查 Base URL 和 API Key" }, { status: 401 })
    )
    await openDialog()

    await user.clear(screen.getByLabelText("图片生成 Base URL"))
    await user.type(screen.getByLabelText("图片生成 Base URL"), "https://provider.example/v1")
    await user.click(screen.getByRole("button", { name: "拉取模型" }))

    expect(await screen.findByText("模型服务拒绝了请求，请检查 Base URL 和 API Key")).toBeTruthy()
    expect(readModelCatalogFromSession()).toEqual([])
  })

  it("validates the discovery URL before calling the proxy", async () => {
    const user = userEvent.setup()
    const fetchMock = providerAwareFetch()
    globalThis.fetch = fetchMock
    await openDialog()

    await user.clear(screen.getByLabelText("图片生成 Base URL"))
    await user.type(screen.getByLabelText("图片生成 Base URL"), "not-a-url")
    await user.click(screen.getByRole("button", { name: "拉取模型" }))

    await waitFor(() => {
      expect(screen.getByText(/先填写正确的 Base URL/)).toBeTruthy()
    })
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(fetchMock).toHaveBeenCalledWith("/api/provider-config", { cache: "no-store" })
    expect(fetchMock).toHaveBeenCalledWith("/api/provider-connections", { cache: "no-store" })
  })

  it("does not reuse a same-base-url catalog from a different connection", async () => {
    const user = userEvent.setup()
    const existing: ConnectionMetadata = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "已有连接",
      slot: "image",
      protocol: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "image-model",
      configured: true,
      createdAt: "2026-08-27T00:00:00.000Z",
      updatedAt: "2026-08-27T00:00:00.000Z",
    }
    saveModelCatalogToSession([{
      id: "image-model",
      connectionId: existing.id,
      baseUrl: existing.baseUrl,
      modalities: ["image"],
      guessedModalities: ["image"],
      confidence: "high",
      confirmed: true,
    }])
    globalThis.fetch = providerWorkbenchFetch([existing], existing.id)
    await openDialog()

    await user.click(screen.getByRole("button", { name: "新建图片生成连接" }))
    await user.type(screen.getByLabelText("图片生成 Base URL"), existing.baseUrl)
    expect(screen.queryByRole("region", { name: "模型目录" })).toBeNull()
  })

  it("labels a successful model pull as connection verification", async () => {
    const user = userEvent.setup()
    globalThis.fetch = providerAwareFetch()
    await openDialog()

    await user.clear(screen.getByLabelText("图片生成 Base URL"))
    await user.type(screen.getByLabelText("图片生成 Base URL"), "https://provider.example/v1")
    await user.click(screen.getByRole("button", { name: "拉取模型" }))

    expect((await screen.findAllByText(/接口已检测/)).length).toBeGreaterThanOrEqual(1)
    expect(screen.queryAllByText("已确认").length).toBe(0)
  })

  it("checks real text inference before exposing a model and saves an available model as default", async () => {
    const user = userEvent.setup()
    const connection: ConnectionMetadata = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Agent 文字连接",
      slot: "text",
      protocol: "openai-compatible",
      baseUrl: "https://provider.example/v1",
      model: "gpt-current",
      configured: true,
      createdAt: "2026-08-27T00:00:00.000Z",
      updatedAt: "2026-08-27T00:00:00.000Z",
    }
    saveModelCatalogToSession([{
      id: "gpt-candidate",
      connectionId: connection.id,
      baseUrl: connection.baseUrl,
      modalities: ["text"],
      guessedModalities: ["text"],
      confidence: "high",
      confirmed: true,
    }])
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === "/api/provider-config" && !init?.method) return Response.json([])
      if (url === "/api/provider-connections" && !init?.method) {
        return Response.json({ connections: [connection], activeBySlot: { text: connection.id } })
      }
      if (url === "/api/models/health" && init?.method === "POST") {
        return Response.json({ status: "available", checkedAt: "2026-08-28T08:00:00.000Z" })
      }
      if (url === "/api/provider-connections" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as ConnectionMetadata & { secret: string }
        return Response.json({ ...connection, model: body.model, updatedAt: "2026-08-28T08:01:00.000Z" })
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    globalThis.fetch = fetchMock
    await openDialog(true)

    expect(await screen.findByText("未检测")).toBeTruthy()
    expect((screen.getByLabelText("Agent 推理模型名") as HTMLInputElement).list?.options).toHaveLength(0)
    await user.click(screen.getByRole("button", { name: "检测模型 gpt-candidate" }))
    expect(await screen.findByText("推理可用")).toBeTruthy()
    expect((screen.getByLabelText("Agent 推理模型名") as HTMLInputElement).list?.options[0]?.value).toBe("gpt-candidate")

    await user.click(screen.getByRole("button", { name: "设为默认模型 gpt-candidate" }))
    await waitFor(() => expect(readApiConfigFromSession().textModel).toBe("gpt-candidate"))
    expect(fetchMock).toHaveBeenCalledWith("/api/models/health", expect.objectContaining({ method: "POST" }))
  })

  it("refreshes server readiness whenever the dialog opens after a provider process restart", async () => {
    let metadataReads = 0
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) !== "/api/provider-config") throw new Error("Unexpected request")
      metadataReads += 1
      return Response.json(metadataReads === 1
        ? [{
            slot: "image",
            protocol: "openai-compatible",
            baseUrl: "https://provider.example/v1",
            model: "gpt-image-1",
            configured: true,
          }]
        : [{
            slot: "image",
            protocol: "openai-compatible",
            baseUrl: "",
            model: "",
            configured: false,
          }])
    })
    render(<CanvasApiConfigDialog />)
    await waitFor(() => expect(metadataReads).toBe(1))

    act(() => window.dispatchEvent(new Event("asui:open-api-config")))

    expect(await screen.findByText("未配置。也可通过 LHY_PROVIDER_*_SECRET 环境变量提供。")).toBeTruthy()
    expect(metadataReads).toBe(2)
  })
})
