import { describe, expect, it } from "vitest"

import { buildComposerSources } from "./composer-sources"

const image = (id: string, name = id) => ({ id, name, src: `data:image/png;base64,${id}` })

describe("composer source chips", () => {
  it("numbers links and uploads as one list so a prompt can name them", () => {
    const sources = buildComposerSources({
      linkedText: [{ id: "text-1", excerpt: "夜色落在城市上空。", state: "fresh" }],
      linkedMedia: [image("media-1")],
      uploads: [image("upload-1")],
    })

    expect(sources.map((source) => [source.id, source.index])).toEqual([
      ["text-1", 1],
      ["media-1", 2],
      ["upload-1", 3],
    ])
  })

  it("keeps linked sources out of the composer's reach", () => {
    const sources = buildComposerSources({
      linkedText: [{ id: "text-1", excerpt: "内容", state: "fresh" }],
      linkedMedia: [image("media-1")],
      uploads: [image("upload-1")],
    })

    expect(sources.map((source) => source.removable)).toEqual([false, false, true])
  })

  it("shows the excerpt so the chip says what it will contribute", () => {
    const [source] = buildComposerSources({
      linkedText: [{ id: "text-1", excerpt: "  夜色落在城市上空。  ", state: "fresh" }],
    })

    expect(source.detail).toBe("夜色落在城市上空。")
  })

  it("lets the current node result name itself instead of looking like an upstream link", () => {
    const [source] = buildComposerSources({
      linkedText: [{ id: "current-text", label: "当前文本", excerpt: "当前结果", state: "fresh" }],
    })

    expect(source.label).toBe("当前文本")
    expect(source.detail).toBe("当前结果")
  })

  it("falls back to the link's state when there is nothing to quote", () => {
    const [source] = buildComposerSources({
      linkedText: [{ id: "text-1", state: "pending" }],
    })

    expect(source.state).toBe("pending")
    expect(source.detail).toContain("上游尚未生成")
  })

  it("gives a script link its own chip kind", () => {
    const [source] = buildComposerSources({
      linkedText: [{ id: "script-1", kind: "script", excerpt: "镜头 01", state: "fresh" }],
    })

    expect(source.kind).toBe("script")
    expect(source.label).toBe("脚本引用")
  })

  it("reads a video upload as a video chip", () => {
    const [source] = buildComposerSources({
      uploads: [{ ...image("clip"), mediaType: "video" as const }],
    })

    expect(source.kind).toBe("video")
    expect(source.previewSrc).toBeTruthy()
  })

  it("truncates a long excerpt instead of stretching the tooltip", () => {
    const [source] = buildComposerSources({
      linkedText: [{ id: "text-1", excerpt: "字".repeat(200), state: "fresh" }],
    })

    expect(Array.from(source.detail)).toHaveLength(81)
    expect(source.detail.endsWith("…")).toBe(true)
  })
})
