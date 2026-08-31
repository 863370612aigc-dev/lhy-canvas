/** @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GenerationPanel } from "./generation-panel"

const originalFetch = globalThis.fetch

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  })
  globalThis.fetch = vi.fn().mockResolvedValue(
    Response.json({ running: false, managed: false, url: "" })
  )
})

afterEach(() => {
  cleanup()
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

describe("GenerationPanel node model picker", () => {
  it("opens reusable image generation settings from the footer summary", async () => {
    const user = userEvent.setup()
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }} x={20} y={40} mode="image"
        prompt="一只纸雕狐狸" status="idle" statusDetail="" referenceImages={[]}
        onPromptChange={vi.fn()} onReferenceImagesChange={vi.fn()} onFill={vi.fn()}
      />,
    )
    await user.click(screen.getByRole("button", { name: "图片生成参数" }))
    expect(screen.getByRole("dialog", { name: "图片生成参数" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "标准画质" })).toBeTruthy()
  })

  it("shows a LibTV-style model menu with capability descriptions and reports a per-node change", async () => {
    const user = userEvent.setup()
    const onModelChange = vi.fn()
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt="一只纸雕狐狸"
        status="idle"
        statusDetail=""
        referenceImages={[]}
        modelId="openai/gpt-image-1"
        availableModels={["openai/gpt-image-1", "seedream-5-pro"]}
        onModelChange={onModelChange}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    const picker = screen.getByRole("combobox", { name: "节点模型" })
    expect(picker.tagName).toBe("BUTTON")
    await user.click(picker)
    expect(screen.getByRole("listbox", { name: "节点模型" })).toBeTruthy()
    expect(screen.getByText("图片生成 · 图片编辑")).toBeTruthy()

    await user.click(screen.getByRole("option", { name: "seedream-5-pro" }))
    expect(onModelChange).toHaveBeenCalledWith("seedream-5-pro")
  })

  it("allows generation when the prompt is supplied by an upstream data node", () => {
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt=""
        hasResolvedPrompt
        status="idle"
        statusDetail=""
        referenceImages={[]}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    expect((screen.getByRole("button", { name: "生成图片" }) as HTMLButtonElement).disabled).toBe(false)
  })

  it("blocks generation while an upstream data source is missing", () => {
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt="本地补充"
        dataState="missing"
        status="idle"
        statusDetail=""
        referenceImages={[]}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    expect((screen.getByRole("button", { name: "生成图片" }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole("status", { name: "上游引用缺失，请重新连接后生成" })).toBeTruthy()
  })

  it("warns without blocking while an upstream source has not generated yet", () => {
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt="本地补充"
        pendingReferenceCount={2}
        status="idle"
        statusDetail=""
        referenceImages={[]}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    // Connect-then-generate is the normal authoring order, so a not-yet-generated
    // upstream node must warn rather than deadlock the button.
    expect((screen.getByRole("button", { name: "生成图片" }) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByRole("status", { name: "2 个上游节点尚未生成，将不带这些引用生成" })).toBeTruthy()
  })

  it("warns that the chosen model will ignore the attached references", () => {
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt="本地补充"
        referenceWarning="该模型不支持参考图，已连接的 2 张会被忽略"
        status="idle"
        statusDetail=""
        referenceImages={[]}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    // The model may still be worth running deliberately, so this warns only.
    expect((screen.getByRole("button", { name: "生成图片" }) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByRole("status", { name: "该模型不支持参考图，已连接的 2 张会被忽略" })).toBeTruthy()
  })

  it("shows the pending and reference warnings together", () => {
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt="本地补充"
        pendingReferenceCount={1}
        referenceWarning="无法确认该模型是否支持参考图"
        status="idle"
        statusDetail=""
        referenceImages={[]}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    expect(screen.getByRole("status", { name: /尚未生成/ })).toBeTruthy()
    expect(screen.getByRole("status", { name: "无法确认该模型是否支持参考图" })).toBeTruthy()
  })

  it("prefers the missing warning when a source is missing and another is pending", () => {
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt="本地补充"
        dataState="missing"
        pendingReferenceCount={1}
        status="idle"
        statusDetail=""
        referenceImages={[]}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    expect((screen.getByRole("button", { name: "生成图片" }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole("status", { name: "上游引用缺失，请重新连接后生成" })).toBeTruthy()
    expect(screen.queryByRole("status", { name: /尚未生成/ })).toBeNull()
  })

  it("opens a viewport editor from the top-right expand control", async () => {
    const user = userEvent.setup()
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt="竹林中的两位武者"
        status="idle"
        statusDetail=""
        referenceImages={[]}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    await user.click(screen.getByRole("button", { name: "放大 Prompt 输入框" }))
    expect(screen.getByRole("dialog", { name: "放大 Prompt 输入框" })).toBeTruthy()
    expect((screen.getByRole("textbox", { name: "放大 Prompt" }) as HTMLTextAreaElement).value).toBe("竹林中的两位武者")
  })
})

describe("GenerationPanel composer chips", () => {
  it("numbers a linked text node alongside the uploads it will generate with", () => {
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt=""
        status="idle"
        statusDetail=""
        referenceImages={[
          { id: "upload-1", name: "参考.png", src: "data:image/png;base64,aa" },
        ]}
        linkedTextSources={[{ id: "text-1", excerpt: "夜色落在城市上空。", state: "fresh" }]}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    const strip = screen.getByLabelText("本次生成引用的内容")
    expect(strip.textContent).toContain("1. 文本引用 · 夜色落在城市上空。")
    expect(strip.textContent).toContain("2. 参考.png")
  })

  it("attaches material from the 参考 chip instead of a nameless plus", async () => {
    const user = userEvent.setup()
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt=""
        status="idle"
        statusDetail=""
        referenceImages={[]}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    const chip = screen.getByRole("button", { name: "参考 · 附加图片或视频素材" })
    expect((chip as HTMLButtonElement).disabled).toBe(false)
    await user.click(chip)
  })

  it("keeps 标记 off until an editing model has a result to mark on", async () => {
    const user = userEvent.setup()
    const onAnnotate = vi.fn()
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt=""
        status="idle"
        statusDetail=""
        referenceImages={[]}
        modelId="gemini-3-pro-image"
        hasResult={false}
        onAnnotate={onAnnotate}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    expect(
      (screen.getByRole("button", { name: /^标记/ }) as HTMLButtonElement).disabled
    ).toBe(true)

    cleanup()
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }}
        x={20}
        y={40}
        mode="image"
        prompt=""
        status="idle"
        statusDetail=""
        referenceImages={[]}
        modelId="gemini-3-pro-image"
        hasResult
        onAnnotate={onAnnotate}
        onPromptChange={vi.fn()}
        onReferenceImagesChange={vi.fn()}
        onFill={vi.fn()}
      />
    )

    await user.click(screen.getByRole("button", { name: /^标记/ }))
    expect(onAnnotate).toHaveBeenCalled()
  })
})

describe("GenerationPanel request scale", () => {
  it("tells the user what a single default run will ask for", () => {
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }} x={20} y={40} mode="image"
        prompt="一只纸雕狐狸" status="idle" statusDetail="" referenceImages={[]}
        onPromptChange={vi.fn()} onReferenceImagesChange={vi.fn()} onFill={vi.fn()}
      />
    )
    expect(screen.getByLabelText(/^本次请求规模：/)).toBeTruthy()
  })

  it("warns that a multi-image run is that many separate requests", () => {
    // Four images is four sequential provider calls, not one call returning
    // four; nothing in the panel said so before.
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }} x={20} y={40} mode="image"
        prompt="一只纸雕狐狸" status="idle" statusDetail="" referenceImages={[]}
        imageGenerationSettings={{ count: 4 }}
        onPromptChange={vi.fn()} onReferenceImagesChange={vi.fn()} onFill={vi.fn()}
      />
    )
    expect(screen.getByLabelText(/将连续发起 4 次生成请求/)).toBeTruthy()
    expect(screen.getByLabelText(/^本次请求规模：4 张/)).toBeTruthy()
  })

  it("stays quiet about request count for a single image", () => {
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:image", kind: "holder" }} x={20} y={40} mode="image"
        prompt="一只纸雕狐狸" status="idle" statusDetail="" referenceImages={[]}
        imageGenerationSettings={{ count: 1 }}
        onPromptChange={vi.fn()} onReferenceImagesChange={vi.fn()} onFill={vi.fn()}
      />
    )
    expect(screen.queryByLabelText(/将连续发起/)).toBeNull()
  })

  it("describes a video run by its length rather than by a count", () => {
    render(
      <GenerationPanel
        selection={{ shapeId: "shape:video", kind: "video" }} x={20} y={40} mode="video"
        prompt="镜头缓慢推进" status="idle" statusDetail="" referenceImages={[]}
        videoDurationSeconds={8} videoResolution="1080p"
        onPromptChange={vi.fn()} onReferenceImagesChange={vi.fn()} onFill={vi.fn()}
      />
    )
    expect(screen.getByLabelText(/^本次请求规模：1 段 8 秒 · 1080p/)).toBeTruthy()
  })
})
