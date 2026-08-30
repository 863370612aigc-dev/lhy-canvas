import { describe, expect, it } from "vitest"

import { RECENT_LIMIT, parseRecentIds, rankCommands, rememberCommand } from "./rank"

const commands = [
  { id: "settings", label: "打开设置", keywords: ["settings"] },
  { id: "usage", label: "打开用量", keywords: ["usage"] },
  { id: "new", label: "创建新项目", keywords: ["new project"] },
]

const ids = (result: ReturnType<typeof rankCommands>) =>
  result.map((entry) => entry.command.id)

describe("ranking", () => {
  it("keeps the registry's order when nothing has been typed or used", () => {
    expect(ids(rankCommands({ commands }))).toEqual(["settings", "usage", "new"])
  })

  it("puts what the user typed first", () => {
    expect(ids(rankCommands({ commands, query: "用量" }))[0]).toBe("usage")
  })

  it("drops commands the query does not reach", () => {
    expect(ids(rankCommands({ commands, query: "用量" }))).toEqual(["usage"])
  })

  it("hides a command that cannot run right now", () => {
    const result = rankCommands({
      commands: [...commands, { id: "clear", label: "清空台账", available: false }],
      query: "清空",
    })
    expect(result).toEqual([])
  })

  it("respects a limit", () => {
    expect(rankCommands({ commands, limit: 2 })).toHaveLength(2)
    expect(rankCommands({ commands, limit: 0 })).toEqual([])
  })
})

describe("recency", () => {
  it("orders the untouched palette by what was used last", () => {
    expect(ids(rankCommands({ commands, recentIds: ["new", "usage"] }))).toEqual([
      "new",
      "usage",
      "settings",
    ])
  })

  it("never floats a weak match above a strong one", () => {
    // A palette where the thing you just typed is not the top result stops
    // being a palette.
    const result = rankCommands({ commands, query: "用量", recentIds: ["settings", "new"] })
    expect(ids(result)[0]).toBe("usage")
  })

  it("breaks a tie between two equally good matches", () => {
    const tied = [
      { id: "a", label: "同名命令" },
      { id: "b", label: "同名命令" },
    ]
    expect(ids(rankCommands({ commands: tied, query: "同名", recentIds: ["b"] }))).toEqual([
      "b",
      "a",
    ])
  })

  it("ignores a remembered command that no longer exists", () => {
    expect(ids(rankCommands({ commands, recentIds: ["deleted"] }))).toEqual([
      "settings",
      "usage",
      "new",
    ])
  })
})

describe("remembering what was run", () => {
  it("moves a repeat to the front instead of adding a second entry", () => {
    expect(rememberCommand(["a", "b", "c"], "b")).toEqual(["b", "a", "c"])
  })

  it("adds a new command at the front", () => {
    expect(rememberCommand(["a"], "b")).toEqual(["b", "a"])
  })

  it("forgets the oldest once the list is full", () => {
    const full = Array.from({ length: RECENT_LIMIT }, (_, index) => `id-${index}`)
    const next = rememberCommand(full, "fresh")
    expect(next).toHaveLength(RECENT_LIMIT)
    expect(next[0]).toBe("fresh")
    expect(next).not.toContain(`id-${RECENT_LIMIT - 1}`)
  })
})

describe("reading the recent list back", () => {
  it("round-trips what it wrote", () => {
    expect(parseRecentIds(JSON.stringify(["a", "b"]))).toEqual(["a", "b"])
  })

  it("returns an empty list for anything it cannot trust", () => {
    // Storage is hand-editable and outlives versions; a stray object reaching
    // indexOf would quietly disable recency rather than fail visibly.
    for (const raw of [null, undefined, "", "{", JSON.stringify({ a: 1 }), JSON.stringify("x")]) {
      expect(parseRecentIds(raw)).toEqual([])
    }
    expect(parseRecentIds(JSON.stringify(["a", 3, null, "b"]))).toEqual(["a", "b"])
  })

  it("drops duplicates and caps the length", () => {
    expect(parseRecentIds(JSON.stringify(["a", "a", "b"]))).toEqual(["a", "b"])
    expect(parseRecentIds(JSON.stringify(Array.from({ length: 50 }, (_, i) => `id-${i}`)))).toHaveLength(
      RECENT_LIMIT
    )
  })
})
