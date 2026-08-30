/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { PREFERENCE_KEYS, invalidatePreferencesSnapshot } from "@/lib/canvas/preferences"
import { COMMAND_RECENTS_KEY } from "@/lib/canvas/command-palette/rank"
import { CommandPalette } from "./command-palette"

const push = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}))

const projects = [
  { id: "brand", name: "品牌视觉" },
  { id: "board", name: "分镜" },
]

beforeEach(() => {
  push.mockClear()
  window.localStorage.clear()
  invalidatePreferencesSnapshot()
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "POST"
        ? Response.json({ id: "created" })
        : Response.json(projects)
    )
  )
  // jsdom has no layout, so nothing to scroll into view.
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.localStorage.clear()
  invalidatePreferencesSnapshot()
})

async function openPalette() {
  const user = userEvent.setup()
  render(<CommandPalette />)
  await user.keyboard("{Meta>}k{/Meta}")
  await screen.findByRole("dialog", { name: "命令面板" })
  return user
}

describe("opening and closing", () => {
  it("stays out of the way until the chord is pressed", () => {
    render(<CommandPalette />)
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("opens on ⌘K and closes on Escape", async () => {
    const user = await openPalette()
    await user.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("closes on the same chord that opened it", async () => {
    const user = await openPalette()
    await user.keyboard("{Meta>}k{/Meta}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("puts the caret in the search field, so the user can type straight away", async () => {
    await openPalette()
    expect(document.activeElement).toBe(screen.getByRole("combobox"))
  })

  it("forgets the query between openings", async () => {
    // Reopening to run something else should not start from the last search.
    const user = await openPalette()
    await user.keyboard("用量")
    await user.keyboard("{Escape}")
    await user.keyboard("{Meta>}k{/Meta}")
    expect(await screen.findByRole("combobox")).toHaveProperty("value", "")
  })
})

describe("finding and running a command", () => {
  it("lists the user's projects once opened", async () => {
    await openPalette()
    expect(await screen.findByText("打开项目 品牌视觉")).toBeTruthy()
  })

  it("navigates on Enter", async () => {
    const user = await openPalette()
    await user.keyboard("用量")
    await user.keyboard("{Enter}")
    expect(push).toHaveBeenCalledWith("/settings#usage")
  })

  it("runs the row that was clicked, not the highlighted one", async () => {
    const user = await openPalette()
    await user.keyboard("设置")
    // Queried by role: the matched text is wrapped in a <mark>, so the label
    // is several text nodes and only the accessible name spans all of them.
    await user.click(await screen.findByRole("option", { name: /存储与备份/ }))
    expect(push).toHaveBeenCalledWith("/settings#storage")
  })

  it("writes a preference instead of navigating", async () => {
    const user = await openPalette()
    await user.keyboard("吸附")
    await user.keyboard("{Enter}")
    expect(window.localStorage.getItem(PREFERENCE_KEYS.snapMode)).toBe("false")
    expect(push).not.toHaveBeenCalled()
  })

  it("creates a project and opens it", async () => {
    const user = await openPalette()
    await user.keyboard("创建")
    await user.keyboard("{Enter}")
    await waitFor(() => expect(push).toHaveBeenCalledWith("/projects/created"))
  })

  it("says so when nothing matches, rather than showing an empty box", async () => {
    const user = await openPalette()
    await user.keyboard("zzzzzz")
    expect(await screen.findByText("没有匹配的命令。")).toBeTruthy()
  })

  it("does nothing on Enter when nothing matches", async () => {
    const user = await openPalette()
    await user.keyboard("zzzzzz")
    await user.keyboard("{Enter}")
    expect(push).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeTruthy()
  })
})

describe("keyboard navigation", () => {
  it("moves the highlight with the arrows", async () => {
    const user = await openPalette()
    const first = screen.getAllByRole("option")[0]
    await user.keyboard("{ArrowDown}")
    expect(first?.getAttribute("aria-selected")).toBe("false")
    expect(screen.getAllByRole("option")[1]?.getAttribute("aria-selected")).toBe("true")
  })

  it("wraps from the first row to the last", async () => {
    const user = await openPalette()
    await user.keyboard("{ArrowUp}")
    const options = screen.getAllByRole("option")
    expect(options.at(-1)?.getAttribute("aria-selected")).toBe("true")
  })

  it("keeps the highlight valid when the list shrinks under it", async () => {
    // Typing after moving down used to leave the highlight past the end, so
    // Enter did nothing and the palette looked broken.
    const user = await openPalette()
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}")
    await user.keyboard("用量")
    const options = screen.getAllByRole("option")
    expect(options).toHaveLength(1)
    expect(options[0]?.getAttribute("aria-selected")).toBe("true")
    await user.keyboard("{Enter}")
    expect(push).toHaveBeenCalledWith("/settings#usage")
  })

  it("never runs a command on Tab", async () => {
    const user = await openPalette()
    await user.keyboard("用量")
    await user.tab()
    expect(push).not.toHaveBeenCalled()
  })

  it("tells assistive technology which row is active", async () => {
    await openPalette()
    const combobox = screen.getByRole("combobox")
    expect(combobox.getAttribute("aria-activedescendant")).toBe("command-0")
    expect(combobox.getAttribute("aria-controls")).toBe("command-palette-list")
  })
})

describe("recency", () => {
  it("floats what was run last to the top next time", async () => {
    const user = await openPalette()
    await user.keyboard("存储")
    await user.keyboard("{Enter}")
    await user.keyboard("{Meta>}k{/Meta}")

    await waitFor(() =>
      expect(screen.getAllByRole("option")[0]?.textContent).toContain("打开设置 · 存储与备份")
    )
  })

  it("survives a reload", async () => {
    window.localStorage.setItem(
      COMMAND_RECENTS_KEY,
      JSON.stringify(["nav:settings:storage"])
    )
    await openPalette()
    expect(screen.getAllByRole("option")[0]?.textContent).toContain("打开设置 · 存储与备份")
  })

  it("ignores a recent list that storage handed back as nonsense", async () => {
    window.localStorage.setItem(COMMAND_RECENTS_KEY, "{not json")
    await openPalette()
    expect(screen.getAllByRole("option").length).toBeGreaterThan(0)
  })
})

describe("when the project list cannot be read", () => {
  it("still offers settings and preferences", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })))
    await openPalette()
    expect(await screen.findByText("打开设置 · 用量")).toBeTruthy()
  })
})

describe("while a Chinese IME is composing", () => {
  it("leaves Enter and the arrows to the candidate list", async () => {
    // Typing 中文 means ArrowDown to walk the IME's candidates and Enter to
    // commit one. Acting on those would run whatever the highlight happened to
    // be sitting on while the user was still typing the search term.
    const user = await openPalette()
    await user.keyboard("用量")
    const before = screen.getAllByRole("option")[0]?.getAttribute("aria-selected")

    for (const key of ["ArrowDown", "Enter"]) {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key, isComposing: true, bubbles: true })
      )
    }

    expect(push).not.toHaveBeenCalled()
    expect(screen.getAllByRole("option")[0]?.getAttribute("aria-selected")).toBe(before)
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("acts on the same keys once composition has ended", async () => {
    const user = await openPalette()
    await user.keyboard("用量")
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", isComposing: false, bubbles: true })
    )
    expect(push).toHaveBeenCalledWith("/settings#usage")
  })
})
