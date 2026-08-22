/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CANVAS_NODE_INTERACTIVE_SELECTOR } from "./canvas-node-shell"
import { ScriptNodeCard } from "./script-node-card"

const shots = [
  {
    id: "shot-1",
    title: "发现地图",
    visual: "女孩在阁楼找到一张地图",
    dialogue: "就是它",
    durationSeconds: 5,
  },
]

afterEach(cleanup)

describe("ScriptNodeCard", () => {
  it("keeps source label associations unique when two cards render together", () => {
    render(
      <div>
        <ScriptNodeCard sourceText="第一段" shots={[]} onSourceTextChange={vi.fn()} onSplit={vi.fn()} onAddShot={vi.fn()} onUpdateShot={vi.fn()} onRemoveShot={vi.fn()} onExpand={vi.fn()} />
        <ScriptNodeCard sourceText="第二段" shots={[]} onSourceTextChange={vi.fn()} onSplit={vi.fn()} onAddShot={vi.fn()} onUpdateShot={vi.fn()} onRemoveShot={vi.fn()} onExpand={vi.fn()} />
      </div>
    )

    const sourceFields = screen.getAllByLabelText("故事脚本")
    const sourceIds = sourceFields.map((field) => field.id)
    expect(new Set(sourceIds).size).toBe(2)
    sourceIds.forEach((id) => expect(document.querySelector(`label[for="${id}"]`)).toBeTruthy())
  })

  it("keeps pointer selection inside the shot list from selecting the canvas node", () => {
    const onCanvasSelect = vi.fn()
    const onPointerDownCapture = (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.target instanceof Element && event.target.closest(CANVAS_NODE_INTERACTIVE_SELECTOR)) return
      onCanvasSelect()
    }
    render(
      <div onPointerDownCapture={onPointerDownCapture}>
        <ScriptNodeCard sourceText="" shots={[]} onSourceTextChange={vi.fn()} onSplit={vi.fn()} onAddShot={vi.fn()} onUpdateShot={vi.fn()} onRemoveShot={vi.fn()} onExpand={vi.fn()} />
      </div>
    )

    fireEvent.pointerDown(screen.getByLabelText("分镜列表"))
    expect(onCanvasSelect).not.toHaveBeenCalled()
  })

  it("uses the shared script shell contract", () => {
    render(
      <ScriptNodeCard
        sourceText=""
        shots={[]}
        onSourceTextChange={vi.fn()}
        onSplit={vi.fn()}
        onAddShot={vi.fn()}
        onUpdateShot={vi.fn()}
        onRemoveShot={vi.fn()}
        onExpand={vi.fn()}
      />
    )

    expect(document.querySelector("section[data-node-kind='script']")).toBeTruthy()
    expect(screen.getByRole("banner").className).toContain("canvas-node-header")
    expect(screen.getByText("故事 → 分镜 → 图片")).toBeTruthy()
    expect(document.querySelector(".canvas-node-shell__body .script-node-card__body")).toBeTruthy()
    expect(document.querySelector(".canvas-node-shell__footer .script-node-card__footer")).toBeTruthy()
  })

  it("guides an empty script node toward the first useful action", () => {
    render(
      <ScriptNodeCard
        sourceText=""
        shots={[]}
        onSourceTextChange={vi.fn()}
        onSplit={vi.fn()}
        onAddShot={vi.fn()}
        onUpdateShot={vi.fn()}
        onRemoveShot={vi.fn()}
        onExpand={vi.fn()}
      />
    )

    expect(screen.getByText("先写故事，再拆成可执行镜头")).toBeTruthy()
    expect(screen.getByRole("button", { name: "拆成分镜" }).hasAttribute("disabled")).toBe(true)
    expect(screen.getByRole("button", { name: "展开到画布" }).hasAttribute("disabled")).toBe(true)
    expect(screen.getByRole("button", { name: "生成分镜视频" }).hasAttribute("disabled")).toBe(true)
  })

  it("offers an explicit upstream pull only when upstream text is available", async () => {
    const user = userEvent.setup()
    const onPullUpstream = vi.fn()
    const { rerender } = render(
      <ScriptNodeCard
        sourceText=""
        shots={[]}
        onSourceTextChange={vi.fn()}
        onSplit={vi.fn()}
        onAddShot={vi.fn()}
        onUpdateShot={vi.fn()}
        onRemoveShot={vi.fn()}
        onExpand={vi.fn()}
        hasUpstreamText={false}
        onPullUpstream={onPullUpstream}
      />
    )

    expect(screen.getByRole("button", { name: "从上游取用" }).hasAttribute("disabled")).toBe(true)

    rerender(
      <ScriptNodeCard
        sourceText=""
        shots={[]}
        onSourceTextChange={vi.fn()}
        onSplit={vi.fn()}
        onAddShot={vi.fn()}
        onUpdateShot={vi.fn()}
        onRemoveShot={vi.fn()}
        onExpand={vi.fn()}
        hasUpstreamText
        onPullUpstream={onPullUpstream}
      />
    )

    await user.click(screen.getByRole("button", { name: "从上游取用" }))
    expect(onPullUpstream).toHaveBeenCalledTimes(1)
  })

  it("closes the chain with a storyboard-to-video action", async () => {
    const user = userEvent.setup()
    const onExpandVideos = vi.fn()
    render(
      <ScriptNodeCard
        sourceText="开场"
        shots={shots}
        onSourceTextChange={vi.fn()}
        onSplit={vi.fn()}
        onAddShot={vi.fn()}
        onUpdateShot={vi.fn()}
        onRemoveShot={vi.fn()}
        onExpand={vi.fn()}
        onExpandVideos={onExpandVideos}
      />
    )

    await user.click(screen.getByRole("button", { name: "生成分镜视频" }))
    expect(onExpandVideos).toHaveBeenCalledTimes(1)
  })

  it("reports source edits and storyboard actions", async () => {
    const user = userEvent.setup()
    const onSourceTextChange = vi.fn()
    const onSplit = vi.fn()
    const onAddShot = vi.fn()
    const onUpdateShot = vi.fn()
    const onRemoveShot = vi.fn()
    const onExpand = vi.fn()
    render(
      <ScriptNodeCard
        sourceText="开场"
        shots={shots}
        onSourceTextChange={onSourceTextChange}
        onSplit={onSplit}
        onAddShot={onAddShot}
        onUpdateShot={onUpdateShot}
        onRemoveShot={onRemoveShot}
        onExpand={onExpand}
      />
    )

    fireEvent.change(screen.getByLabelText("故事脚本"), { target: { value: "新的开场" } })
    expect(onSourceTextChange).toHaveBeenCalledWith("新的开场")

    await user.click(screen.getByRole("button", { name: "重新拆分" }))
    await user.click(screen.getByRole("button", { name: "新增镜头" }))
    await user.click(screen.getByRole("button", { name: "展开到画布" }))
    expect(onSplit).toHaveBeenCalledTimes(1)
    expect(onAddShot).toHaveBeenCalledTimes(1)
    expect(onExpand).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByLabelText("镜头 1 画面"), {
      target: { value: "地图在风中展开" },
    })
    expect(onUpdateShot).toHaveBeenCalledWith("shot-1", { visual: "地图在风中展开" })

    await user.click(screen.getByRole("button", { name: "删除镜头 1" }))
    expect(onRemoveShot).toHaveBeenCalledWith("shot-1")
  })

  it("shows shot count and total duration", () => {
    render(
      <ScriptNodeCard
        sourceText="开场"
        shots={[...shots, { ...shots[0], id: "shot-2", durationSeconds: 7 }]}
        onSourceTextChange={vi.fn()}
        onSplit={vi.fn()}
        onAddShot={vi.fn()}
        onUpdateShot={vi.fn()}
        onRemoveShot={vi.fn()}
        onExpand={vi.fn()}
      />
    )

    expect(screen.getByText("2 镜 · 12 秒")).toBeTruthy()
  })

  it("lets the header drag the canvas node while controls stay interactive", () => {
    const onCanvasPointerDown = vi.fn()
    render(
      <div onPointerDown={onCanvasPointerDown}>
        <ScriptNodeCard
          sourceText=""
          shots={[]}
          onSourceTextChange={vi.fn()}
          onSplit={vi.fn()}
          onAddShot={vi.fn()}
          onUpdateShot={vi.fn()}
          onRemoveShot={vi.fn()}
          onExpand={vi.fn()}
        />
      </div>
    )

    fireEvent.pointerDown(screen.getByText("结构化脚本"))
    expect(onCanvasPointerDown).toHaveBeenCalledTimes(1)
    onCanvasPointerDown.mockClear()
    fireEvent.pointerDown(screen.getByLabelText("故事脚本"))
    expect(onCanvasPointerDown).not.toHaveBeenCalled()
  })

  it("reports lower-right drag distance for resizing the script node", () => {
    const onResize = vi.fn()
    render(
      <ScriptNodeCard
        sourceText=""
        shots={[]}
        onSourceTextChange={vi.fn()}
        onSplit={vi.fn()}
        onAddShot={vi.fn()}
        onUpdateShot={vi.fn()}
        onRemoveShot={vi.fn()}
        onExpand={vi.fn()}
        onResize={onResize}
      />
    )

    const resizeHandle = screen.getByRole("button", { name: "调整脚本节点大小" })
    expect(resizeHandle.className).toContain("canvas-node-resize-handle")
    fireEvent.pointerDown(resizeHandle, {
      clientX: 100,
      clientY: 120,
    })
    fireEvent.pointerMove(window, { clientX: 144, clientY: 156 })
    fireEvent.pointerUp(window)

    expect(onResize).toHaveBeenLastCalledWith({ x: 44, y: 36 })
  })
})
