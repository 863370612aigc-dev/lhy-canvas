import { describe, expect, it } from "vitest"

import { DEFAULT_PREFERENCES } from "../preferences"
import { buildCommandRegistry } from "./registry"

const build = (
  preferences = DEFAULT_PREFERENCES,
  projects?: readonly { id: string; name: string }[]
) => buildCommandRegistry({ preferences, ...(projects ? { projects } : {}) })

const byId = (id: string, ...args: Parameters<typeof build>) =>
  build(...args).find((command) => command.id === id)

describe("what the palette offers", () => {
  it("reaches every settings section directly", () => {
    // The point of the palette is skipping the trip through the page.
    const hrefs = build()
      .filter((command) => command.id.startsWith("nav:settings:"))
      .map((command) => (command.action.kind === "navigate" ? command.action.href : ""))
    expect(hrefs).toEqual([
      "/settings#canvas",
      "/settings#generation",
      "/settings#usage",
      "/settings#agent",
      "/settings#connections",
      "/settings#storage",
    ])
  })

  it("lists the user's projects, newest source order kept", () => {
    const commands = build(DEFAULT_PREFERENCES, [
      { id: "alpha", name: "品牌视觉" },
      { id: "beta", name: "分镜" },
    ])
    expect(commands.slice(0, 2).map((command) => command.label)).toEqual([
      "打开项目 品牌视觉",
      "打开项目 分镜",
    ])
    expect(commands[0]?.action).toEqual({ kind: "navigate", href: "/projects/alpha" })
  })

  it("puts projects ahead of everything else", () => {
    // Opening a project is the reason to reach for the palette; a preference
    // toggle is not.
    const commands = build(DEFAULT_PREFERENCES, [{ id: "a", name: "甲" }])
    expect(commands[0]?.id).toBe("project:a")
  })

  it("offers project creation even when there are no projects", () => {
    expect(byId("project:new")).toBeTruthy()
  })

  it("carries no destructive command", () => {
    // Nothing in the palette should be able to delete or overwrite the user's
    // work on a single keystroke; the palette takes you to where such an
    // action lives instead of performing it.
    for (const command of build()) {
      expect(command.action.kind).not.toBe("delete")
      expect(command.label).not.toMatch(/删除|清空/)
    }
  })
})

describe("how commands are named", () => {
  it("names a toggle by the outcome, not by the setting", () => {
    // A row labelled with a noun makes the user guess which way it will go.
    expect(byId("pref:snap", { ...DEFAULT_PREFERENCES, snapMode: true })?.label).toBe(
      "关闭节点吸附"
    )
    expect(byId("pref:snap", { ...DEFAULT_PREFERENCES, snapMode: false })?.label).toBe(
      "开启节点吸附"
    )
  })

  it("names the Agent switch by the mode it moves to", () => {
    expect(
      byId("pref:agent-mode", { ...DEFAULT_PREFERENCES, agentExecutionMode: "confirm" })?.label
    ).toBe("Agent 改为「直接执行」")
    expect(
      byId("pref:agent-mode", { ...DEFAULT_PREFERENCES, agentExecutionMode: "auto" })?.label
    ).toBe("Agent 改为「先确认」")
  })

  it("shows the current value beside a choice, so the row explains itself", () => {
    expect(byId("pref:image-count:4")?.hint).toBe("当前 1 张")
  })
})

describe("commands that would change nothing", () => {
  it("leaves out the option that is already selected", () => {
    // Otherwise the palette fills with rows that do nothing, and the user
    // learns that pressing Enter is a coin flip.
    const preferences = {
      ...DEFAULT_PREFERENCES,
      imageDefaults: { ...DEFAULT_PREFERENCES.imageDefaults, count: 2 as const },
    }
    const counts = build(preferences)
      .filter((command) => command.id.startsWith("pref:image-count:"))
      .map((command) => command.id)
    expect(counts).toEqual(["pref:image-count:1", "pref:image-count:4"])
  })

  it("still offers every other resolution and quality", () => {
    const ids = build().map((command) => command.id)
    expect(ids).toContain("pref:image-resolution:2K")
    expect(ids).toContain("pref:image-resolution:4K")
    expect(ids).not.toContain("pref:image-resolution:1K")
    expect(ids).toContain("pref:image-quality:high")
    expect(ids).not.toContain("pref:image-quality:standard")
  })

  it("patches only the field it names, leaving the other defaults alone", () => {
    const command = byId("pref:image-quality:high")
    expect(command?.action).toEqual({
      kind: "preference",
      patch: {
        imageDefaults: { ...DEFAULT_PREFERENCES.imageDefaults, quality: "high" },
      },
    })
  })
})

describe("finding commands by typing", () => {
  it("gives every command a stable id", () => {
    const ids = build(DEFAULT_PREFERENCES, [{ id: "a", name: "甲" }]).map(
      (command) => command.id
    )
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("gives the Chinese labels latin aliases, so an English query still lands", () => {
    const commands = build()
    for (const command of commands) {
      expect(command.keywords?.length ?? 0).toBeGreaterThan(0)
    }
  })
})
