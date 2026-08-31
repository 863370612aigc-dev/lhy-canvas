import { describe, expect, it } from "vitest"

import { isCjkQuery, matchCommand, type MatchableCommand } from "./match"

const command: MatchableCommand = {
  label: "打开设置",
  section: "导航",
  keywords: ["settings", "preferences", "shezhi"],
}

const score = (query: string, target: MatchableCommand = command) => matchCommand(query, target)?.score ?? -1

describe("what counts as a match", () => {
  it("matches everything, equally, on an empty query", () => {
    // An untouched palette has no text to rank by, so the caller orders it by
    // recency instead.
    expect(matchCommand("", command)).toEqual({ score: 0, range: null })
    expect(matchCommand("   ", command)?.score).toBe(0)
  })

  it("returns nothing when the query is simply absent", () => {
    expect(matchCommand("zzzz", command)).toBeNull()
  })

  it("ignores case and surrounding space", () => {
    expect(score("  SETTINGS  ")).toBe(score("settings"))
  })
})

describe("how strongly a match scores", () => {
  it("ranks exact above prefix above word-start above substring", () => {
    const target = { label: "生成默认值 image defaults" }
    expect(score("生成默认值 image defaults", target)).toBeGreaterThan(score("生成默认", target))
    expect(score("生成默认", target)).toBeGreaterThan(score("image", target))
    expect(score("image", target)).toBeGreaterThan(score("mage", target))
  })

  it("prefers a hit in the label over the same hit in a hidden alias", () => {
    // The user is reading labels; a result whose label does not contain what
    // they typed reads as noise however good the alias match was.
    const labelled = { label: "usage", keywords: ["x"] }
    const aliased = { label: "用量", keywords: ["usage"] }
    expect(score("usage", labelled)).toBeGreaterThan(score("usage", aliased))
  })

  it("prefers a hit near the start of the label", () => {
    const early = { label: "备份设置" }
    const late = { label: "存储与备份的高级设置" }
    expect(score("设置", early)).toBeGreaterThan(score("设置", late))
  })

  it("prefers a tight subsequence over a scattered one", () => {
    expect(score("abc", { label: "abcx" })).toBeGreaterThan(score("abc", { label: "axxbxxc" }))
  })

  it("never scores a match at or below zero, so a match is never mistaken for an empty query", () => {
    expect(score("abc", { label: "a" + "x".repeat(200) + "b" + "x".repeat(200) + "c" })).toBeGreaterThan(0)
  })
})

describe("Chinese queries", () => {
  it("treats CJK as characters to contain, not as a fuzzy sequence", () => {
    // Chinese labels are two or three characters, each a word's worth of
    // meaning. Subsequence matching them would make nearly every query match
    // nearly every command.
    expect(isCjkQuery("设置")).toBe(true)
    expect(isCjkQuery("settings")).toBe(false)
    expect(matchCommand("打设", { label: "打开设置" })).toBeNull()
    expect(matchCommand("设置", { label: "打开设置" })).not.toBeNull()
  })

  it("still finds a command through its latin alias", () => {
    expect(matchCommand("settings", command)).not.toBeNull()
  })

  it("handles a query mixing Chinese and latin", () => {
    expect(matchCommand("设置 x", { label: "设置 x" })).not.toBeNull()
    expect(matchCommand("设置x", { label: "打开设置" })).toBeNull()
  })
})

describe("highlighting", () => {
  it("reports where a contiguous hit sits in the label", () => {
    expect(matchCommand("设置", { label: "打开设置" })?.range).toEqual([2, 4])
    expect(matchCommand("打开", { label: "打开设置" })?.range).toEqual([0, 2])
  })

  it("reports no range when the label was not what matched", () => {
    expect(matchCommand("settings", command)?.range).toBeNull()
  })

  it("reports no range for a scattered match, rather than underlining the whole label", () => {
    expect(matchCommand("ac", { label: "abc" })?.range).toBeNull()
  })

  it("counts in code points, so an emoji before the match does not shift it", () => {
    // Every consumer slices with [...text] to avoid halving an emoji; a UTF-16
    // index would move the underline one place left per astral character.
    const label = "🎬🎬设置"
    const range = matchCommand("设置", { label })?.range
    expect(range).toEqual([2, 4])
    expect([...label].slice(range![0], range![1]).join("")).toBe("设置")
  })

  it("measures the query in code points too", () => {
    const label = "前缀🎬🎬后缀"
    const range = matchCommand("🎬🎬", { label })?.range
    expect([...label].slice(range![0], range![1]).join("")).toBe("🎬🎬")
  })
})
