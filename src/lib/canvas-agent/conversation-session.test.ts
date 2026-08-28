import { describe, expect, it } from "vitest"

import {
  readConversationSession,
  readConversationStartedAt,
  writeConversationStartedAt,
  type ConversationSessionStorage,
} from "./conversation-session"

class MemorySessionStorage implements ConversationSessionStorage {
  private readonly values = new Map<string, string>()

  getItem(key: string) {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string) {
    this.values.set(key, value)
  }
}

describe("canvas agent conversation session", () => {
  it("restores a new conversation after the page is remounted", () => {
    const storage = new MemorySessionStorage()
    const startedAt = "2026-08-06T10:30:00.000Z"

    writeConversationStartedAt(storage, startedAt, "project-a")

    expect(readConversationStartedAt(storage, "project-a")).toBe(startedAt)
    expect(readConversationStartedAt(storage, "project-b")).toBe("")
  })

  it("ignores missing or invalid persisted timestamps", () => {
    const storage = new MemorySessionStorage()
    storage.setItem("asui:canvas-agent:conversation-started-at:project-a", "not-a-date")

    expect(readConversationStartedAt(storage, "project-a")).toBe("")
  })

  it("switches to the selected project's session when the project changes", () => {
    const storage = new MemorySessionStorage()
    writeConversationStartedAt(storage, "2026-08-06T10:30:00.000Z", "project-a")
    writeConversationStartedAt(storage, "2026-08-07T10:30:00.000Z", "project-b")

    expect(readConversationSession(storage, "project-a")).toEqual({
      conversationStartedAt: "2026-08-06T10:30:00.000Z",
      showHistory: false,
    })
    expect(readConversationSession(storage, "project-b")).toEqual({
      conversationStartedAt: "2026-08-07T10:30:00.000Z",
      showHistory: false,
    })
  })
})
