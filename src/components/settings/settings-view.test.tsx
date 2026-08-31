/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { PREFERENCE_KEYS, invalidatePreferencesSnapshot } from "@/lib/canvas/preferences"
import { SettingsView } from "./settings-view"

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}))

beforeEach(() => {
  window.localStorage.clear()
  invalidatePreferencesSnapshot()
  // The usage panel reads the ledger from the local server, which no test
  // here is about.
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ records: [] })))
  // jsdom ships neither of these; the page observes scroll position only to
  // highlight the current section.
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    }
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.localStorage.clear()
  invalidatePreferencesSnapshot()
})

describe("settings view", () => {
  it("applies a change immediately, with no save step", async () => {
    // Preferences are the one place a save button is wrong: the choice is the
    // action.
    const user = userEvent.setup()
    render(<SettingsView />)

    expect(screen.queryByRole("button", { name: /保存/ })).toBeNull()
    await user.click(screen.getByRole("switch", { name: "节点吸附" }))

    expect(window.localStorage.getItem(PREFERENCE_KEYS.snapMode)).toBe("false")
  })

  it("shows the value that is actually stored", () => {
    window.localStorage.setItem(PREFERENCE_KEYS.agentExecutionMode, "auto")
    invalidatePreferencesSnapshot()
    render(<SettingsView />)

    expect(screen.getByRole("radio", { name: "直接执行" })).toHaveProperty(
      "ariaChecked",
      "true"
    )
  })

  it("writes the agent execution mode under the key the canvas reads", async () => {
    const user = userEvent.setup()
    render(<SettingsView />)

    await user.click(screen.getByRole("radio", { name: "直接执行" }))

    expect(window.localStorage.getItem(PREFERENCE_KEYS.agentExecutionMode)).toBe("auto")
  })

  it("keeps the other image defaults when one of them changes", async () => {
    const user = userEvent.setup()
    render(<SettingsView />)

    await user.click(screen.getByRole("radio", { name: "4 张" }))
    await user.click(screen.getByRole("radio", { name: "高" }))

    const stored = JSON.parse(
      window.localStorage.getItem(PREFERENCE_KEYS.imageDefaults) ?? "{}"
    )
    expect(stored.count).toBe(4)
    expect(stored.quality).toBe("high")
  })

  it("tells the user what the chosen defaults will actually request", async () => {
    const user = userEvent.setup()
    render(<SettingsView />)

    await user.click(screen.getByRole("radio", { name: "4 张" }))

    // The summary carries separators; the radio label is just "4 张".
    expect(screen.getByText(/^4 张 · /)).toBeTruthy()
  })

  it("survives storage being unavailable", () => {
    // Private windows throw on read; the page must still render its defaults.
    const getItem = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("blocked")
      })
    invalidatePreferencesSnapshot()

    expect(() => render(<SettingsView />)).not.toThrow()
    expect(screen.getByRole("switch", { name: "节点吸附" })).toHaveProperty(
      "ariaChecked",
      "true"
    )
    getItem.mockRestore()
  })

  it("offers every section in the navigation", () => {
    render(<SettingsView />)
    const nav = screen.getByRole("navigation", { name: "设置分区" })
    for (const label of ["画布", "生成默认值", "Agent", "连接与模型", "存储与备份"]) {
      expect(within(nav).getByText(label)).toBeTruthy()
    }
  })
})

function within(element: HTMLElement) {
  return {
    getByText(text: string) {
      const found = Array.from(element.querySelectorAll("*")).find(
        (node) => node.textContent?.trim() === text
      )
      if (!found) throw new Error(`not found in nav: ${text}`)
      return found
    },
  }
}
