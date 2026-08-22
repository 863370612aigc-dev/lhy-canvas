/** @vitest-environment jsdom */

import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CanvasApiConfigDialog } from "./canvas-toolbar"
import { readApiConfigFromSession } from "@/lib/canvas/api-config"
import { readModelCatalogFromSession } from "@/lib/canvas/model-catalog"

const originalFetch = globalThis.fetch

beforeEach(() => {
  window.sessionStorage.clear()
  window.localStorage.clear()
})

afterEach(() => {
  cleanup()
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

async function openDialog() {
  render(<CanvasApiConfigDialog />)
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
    if (url === "/api/provider-config" && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as {
        slot: "text" | "image" | "video"
        protocol: "openai-compatible" | "anthropic" | "vertex-express"
        baseUrl: string
        model: string
        secret: string
      }
      return Response.json({
        slot: body.slot,
        protocol: body.protocol,
        baseUrl: body.baseUrl.replace(/\/$/, ""),
        model: body.model,
        configured: Boolean(body.secret),
      })
    }
    if (url === "/api/models") return modelResponse.clone()
    throw new Error(`Unexpected fetch: ${url}`)
  })
}

describe("CanvasApiConfigDialog model catalog", () => {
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
    await user.click(screen.getByRole("button", { name: "保存配置" }))

    expect(screen.getByRole("dialog", { name: "API 配置" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "保存成功" })).toBeTruthy()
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
      if (String(url) !== "/api/provider-config" || init?.method !== "POST") return []
      return [(JSON.parse(String(init.body)) as { secret: string }).secret]
    })
    expect(secretsSent).toEqual(["secret-key"])
  })

  it("blocks a save that cannot run and names every problem at once", async () => {
    const user = userEvent.setup()
    globalThis.fetch = providerAwareFetch()
    await openDialog()

    await user.clear(screen.getByLabelText("图片生成 Base URL"))
    await user.clear(screen.getByLabelText("图片生成模型名"))
    await user.click(screen.getByRole("button", { name: "保存配置" }))

    const issues = screen.getByRole("list", { name: "配置检查结果" })
    expect(issues.querySelectorAll("li").length).toBeGreaterThanOrEqual(2)
    expect(screen.getByRole("status", { name: "请填写 Base URL" })).toBeTruthy()
    expect(screen.getByRole("status", { name: "请填写模型名称" })).toBeTruthy()
    // Nothing reached the server, so no configuration was stored.
    const configPosts = (globalThis.fetch as ReturnType<typeof providerAwareFetch>).mock.calls
      .filter(([url, init]) => String(url) === "/api/provider-config" && init?.method === "POST")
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
    await user.click(screen.getByRole("button", { name: "保存配置" }))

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
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenCalledWith("/api/provider-config", { cache: "no-store" })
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
