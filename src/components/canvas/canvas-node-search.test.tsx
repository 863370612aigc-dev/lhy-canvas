/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { SearchableNode } from "@/lib/canvas/node-search/search"
import { CanvasNodeSearch, OPEN_NODE_SEARCH_EVENT } from "./canvas-node-search"

afterEach(cleanup)

const nodes: SearchableNode[] = [
  { nodeId: "a", kind: "image", text: "赛博朋克街道，霓虹灯反射在地面" },
  { nodeId: "b", kind: "video", text: "镜头缓慢推进，穿过霓虹招牌" },
  { nodeId: "c", kind: "script", text: "第一幕：主角走出地铁站" },
  { nodeId: "pending", kind: "image", text: "还在生成的图", ready: false },
]

async function openSearch(overrides: { nodes?: SearchableNode[] } = {}) {
  const onJump = vi.fn()
  const getNodes = vi.fn(() => overrides.nodes ?? nodes)
  const user = userEvent.setup()
  render(<CanvasNodeSearch getNodes={getNodes} onJump={onJump} />)
  await user.keyboard("{Meta>}f{/Meta}")
  await screen.findByRole("dialog", { name: "搜索画布节点" })
  return { user, onJump, getNodes }
}

describe("opening and closing", () => {
  it("stays hidden until the chord is pressed", () => {
    render(<CanvasNodeSearch getNodes={() => nodes} onJump={vi.fn()} />)
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("opens on ⌘F and closes on Escape", async () => {
    const { user } = await openSearch()
    await user.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("closes on the same chord", async () => {
    const { user } = await openSearch()
    await user.keyboard("{Meta>}f{/Meta}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("closes from the button", async () => {
    const { user } = await openSearch()
    await user.click(screen.getByRole("button", { name: "关闭搜索" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("focuses the field, so the user can type straight away", async () => {
    await openSearch()
    expect(document.activeElement).toBe(screen.getByRole("combobox"))
  })

  it("reads the canvas once per opening, not once per keystroke", async () => {
    // Walking every shape on a large canvas per character would make typing
    // stutter, and the canvas cannot change while this box has focus.
    const { user, getNodes } = await openSearch()
    await user.keyboard("霓虹灯")
    expect(getNodes).toHaveBeenCalledTimes(1)
  })
})

describe("searching", () => {
  it("says what to type before anything is typed", async () => {
    // Listing every node would be a hundred rows of "图片".
    await openSearch()
    expect(screen.queryAllByRole("option")).toHaveLength(0)
    expect(screen.getByText(/输入提示词里的字/)).toBeTruthy()
  })

  it("lists the nodes whose text matches", async () => {
    const { user } = await openSearch()
    await user.keyboard("霓虹")
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2))
  })

  it("finds nodes by their kind", async () => {
    const { user } = await openSearch()
    await user.keyboard("脚本")
    const options = await screen.findAllByRole("option")
    expect(options).toHaveLength(1)
    expect(options[0]?.textContent).toContain("第一幕")
  })

  it("shows how many matched", async () => {
    const { user } = await openSearch()
    await user.keyboard("霓虹")
    expect(await screen.findByText("2")).toBeTruthy()
  })

  it("says so when nothing matches", async () => {
    const { user } = await openSearch()
    await user.keyboard("完全没有的词")
    expect(await screen.findByText("没有找到匹配的节点。")).toBeTruthy()
  })

  it("marks a node that has not finished generating", async () => {
    // Finding the one that failed is often the whole reason to search.
    const { user } = await openSearch()
    await user.keyboard("还在生成")
    expect(await screen.findByText("未完成")).toBeTruthy()
  })

  it("labels each result with its kind", async () => {
    const { user } = await openSearch()
    await user.keyboard("镜头")
    const option = await screen.findByRole("option")
    expect(option.textContent).toContain("视频")
  })
})

describe("going to a result", () => {
  it("jumps on Enter and closes", async () => {
    const { user, onJump } = await openSearch()
    await user.keyboard("第一幕")
    await screen.findByRole("option")
    await user.keyboard("{Enter}")
    expect(onJump).toHaveBeenCalledWith("c")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("jumps to the row that was clicked", async () => {
    const { user, onJump } = await openSearch()
    await user.keyboard("霓虹")
    const options = await screen.findAllByRole("option")
    await user.click(options[1]!)
    expect(onJump).toHaveBeenCalledTimes(1)
  })

  it("does nothing on Enter when nothing matched", async () => {
    const { user, onJump } = await openSearch()
    await user.keyboard("没有这个")
    await user.keyboard("{Enter}")
    expect(onJump).not.toHaveBeenCalled()
  })

  it("forgets the query, so the next search starts clean", async () => {
    const { user } = await openSearch()
    await user.keyboard("第一幕")
    await screen.findByRole("option")
    await user.keyboard("{Enter}")
    await user.keyboard("{Meta>}f{/Meta}")
    expect(await screen.findByRole("combobox")).toHaveProperty("value", "")
  })
})

describe("keyboard navigation", () => {
  it("moves the highlight with the arrows", async () => {
    const { user } = await openSearch()
    await user.keyboard("霓虹")
    await screen.findAllByRole("option")
    await user.keyboard("{ArrowDown}")
    expect(screen.getAllByRole("option")[1]?.getAttribute("aria-selected")).toBe("true")
  })

  it("keeps the highlight valid when the list shrinks under it", async () => {
    const { user, onJump } = await openSearch()
    await user.keyboard("霓虹")
    await user.keyboard("{ArrowDown}")
    await user.keyboard("招牌")
    const options = await screen.findAllByRole("option")
    expect(options).toHaveLength(1)
    await user.keyboard("{Enter}")
    expect(onJump).toHaveBeenCalledWith("b")
  })

  it("tells assistive technology which row is active", async () => {
    const { user } = await openSearch()
    await user.keyboard("霓虹")
    await screen.findAllByRole("option")
    expect(screen.getByRole("combobox").getAttribute("aria-activedescendant")).toBe(
      "node-result-0"
    )
  })
})

describe("the toolbar button", () => {
  it("opens the panel through the event the toolbar dispatches", async () => {
    // The toolbar renders inside tldraw's own tree, so an event is the seam
    // that avoids threading a callback through it.
    render(<CanvasNodeSearch getNodes={() => nodes} onJump={vi.fn()} />)
    expect(screen.queryByRole("dialog")).toBeNull()

    window.dispatchEvent(new CustomEvent(OPEN_NODE_SEARCH_EVENT))

    expect(await screen.findByRole("dialog", { name: "搜索画布节点" })).toBeTruthy()
  })
})
