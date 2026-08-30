import { describe, expect, it } from "vitest"

import {
  NODE_SEARCH_NO_TEXT,
  NODE_SEARCH_SNIPPET_WIDTH,
  searchCanvasNodes,
  snippetAround,
  type SearchableNode,
} from "./search"

const nodes: SearchableNode[] = [
  { nodeId: "a", kind: "image", text: "赛博朋克街道，霓虹灯反射在湿漉漉的地面" },
  { nodeId: "b", kind: "video", text: "镜头缓慢推进，穿过霓虹招牌" },
  { nodeId: "c", kind: "script", text: "第一幕：主角走出地铁站" },
  { nodeId: "d", kind: "image", ready: false },
]

const ids = (query: string, list: readonly SearchableNode[] = nodes) =>
  searchCanvasNodes({ nodes: list, query }).map((result) => result.node.nodeId)

describe("finding nodes", () => {
  it("finds a node by what its prompt says", () => {
    expect(ids("霓虹")).toEqual(["a", "b"])
  })

  it("finds a node by its kind", () => {
    // "把所有视频找出来" is a real thing to want, and the kind is the only
    // handle a node with no prompt has.
    expect(ids("视频")).toEqual(["b"])
  })

  it("returns nothing for a query nothing matches", () => {
    expect(ids("完全不相关的词")).toEqual([])
  })

  it("returns nothing at all for an empty query", () => {
    // The command palette lists everything when untouched because its commands
    // are a curated set. A hundred rows of "图片" is not a useful default.
    expect(searchCanvasNodes({ nodes, query: "" })).toEqual([])
    expect(searchCanvasNodes({ nodes, query: "   " })).toEqual([])
  })

  it("still finds a node that has not produced anything", () => {
    // Finding the node that failed is frequently the whole reason to search.
    expect(ids("图片")).toContain("d")
  })

  it("puts the closer match first", () => {
    const result = searchCanvasNodes({
      nodes: [
        { nodeId: "loose", kind: "text", text: "前面很多字然后才是霓虹" },
        { nodeId: "tight", kind: "text", text: "霓虹" },
      ],
      query: "霓虹",
    })
    expect(result[0]?.node.nodeId).toBe("tight")
  })

  it("keeps canvas order between two equally good matches", () => {
    // Otherwise the list reshuffles between keystrokes that changed nothing.
    const same: SearchableNode[] = [
      { nodeId: "first", kind: "text", text: "同样的一句话" },
      { nodeId: "second", kind: "text", text: "同样的一句话" },
    ]
    expect(ids("同样", same)).toEqual(["first", "second"])
  })

  it("respects a limit", () => {
    const many = Array.from({ length: 50 }, (_, index) => ({
      nodeId: `n${index}`,
      kind: "text" as const,
      text: "霓虹",
    }))
    expect(searchCanvasNodes({ nodes: many, query: "霓虹", limit: 5 })).toHaveLength(5)
  })

  it("labels each result with the kind a person would say", () => {
    const [result] = searchCanvasNodes({ nodes, query: "第一幕" })
    expect(result?.kindLabel).toBe("脚本")
  })
})

describe("the preview line", () => {
  it("shows the text around the match, not the start of the node", () => {
    // A script node holds thousands of characters; its first sixty have
    // nothing to do with why it was found.
    const long = `${"前".repeat(300)}关键词${"后".repeat(300)}`
    const [result] = searchCanvasNodes({
      nodes: [{ nodeId: "long", kind: "script", text: long }],
      query: "关键词",
    })
    expect(result?.snippet).toContain("关键词")
    expect([...(result?.snippet ?? "")].length).toBeLessThanOrEqual(
      NODE_SEARCH_SNIPPET_WIDTH + 2
    )
  })

  it("points the highlight at the match inside the window it cut", () => {
    const long = `${"前".repeat(300)}关键词${"后".repeat(300)}`
    const [result] = searchCanvasNodes({
      nodes: [{ nodeId: "long", kind: "script", text: long }],
      query: "关键词",
    })
    const snippet = [...(result?.snippet ?? "")]
    const range = result?.range
    expect(range).toBeTruthy()
    expect(snippet.slice(range![0], range![1]).join("")).toBe("关键词")
  })

  it("says so plainly when a node carries no text", () => {
    const [result] = searchCanvasNodes({ nodes, query: "图片" })
    const empty = searchCanvasNodes({ nodes, query: "图片" }).find(
      (entry) => entry.node.nodeId === "d"
    )
    expect(result).toBeTruthy()
    expect(empty?.snippet).toBe(NODE_SEARCH_NO_TEXT)
    expect(empty?.range).toBeNull()
  })
})

describe("windowing a long string", () => {
  it("leaves a short string exactly as it is", () => {
    expect(snippetAround("短文本", [0, 2])).toEqual({ snippet: "短文本", range: [0, 2] })
  })

  it("marks both cut ends with an ellipsis", () => {
    const text = "x".repeat(400)
    const { snippet } = snippetAround(text, [200, 203], 20)
    expect(snippet.startsWith("…")).toBe(true)
    expect(snippet.endsWith("…")).toBe(true)
  })

  it("does not open with an ellipsis when the match is at the start", () => {
    const text = `开头${"x".repeat(400)}`
    const { snippet, range } = snippetAround(text, [0, 2], 20)
    expect(snippet.startsWith("…")).toBe(false)
    expect(range).toEqual([0, 2])
  })

  it("still fills the line when the match sits at the very end", () => {
    // Anchoring naively on the match would leave a two-character stub.
    const text = `${"x".repeat(400)}结尾`
    const { snippet } = snippetAround(text, [400, 402], 20)
    expect([...snippet].length).toBeGreaterThan(20)
    expect(snippet.endsWith("结尾")).toBe(true)
  })

  it("cuts by code point, so an emoji is never halved", () => {
    const text = "🎬".repeat(200)
    const { snippet } = snippetAround(text, null, 10)
    expect(snippet.includes("�")).toBe(false)
    expect([...snippet]).toHaveLength(11)
  })

  it("previews the start when there is no match to centre on", () => {
    const { snippet, range } = snippetAround("y".repeat(200), null, 10)
    expect(snippet).toBe(`${"y".repeat(10)}…`)
    expect(range).toBeNull()
  })
})
