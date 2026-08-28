const CONVERSATION_STARTED_AT_KEY =
  "asui:canvas-agent:conversation-started-at"

function conversationStartedAtKey(projectId?: string) {
  const normalizedProjectId = projectId?.trim()
  return normalizedProjectId
    ? `${CONVERSATION_STARTED_AT_KEY}:${normalizedProjectId}`
    : CONVERSATION_STARTED_AT_KEY
}

export type ConversationSessionStorage = {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

export function readConversationSession(
  storage: ConversationSessionStorage | undefined,
  projectId: string
) {
  return {
    conversationStartedAt: readConversationStartedAt(storage, projectId),
    showHistory: false,
  }
}

export function readConversationStartedAt(
  storage?: ConversationSessionStorage,
  projectId?: string
) {
  if (!storage) return ""

  try {
    const value = storage.getItem(conversationStartedAtKey(projectId)) ?? ""
    return value && !Number.isNaN(Date.parse(value)) ? value : ""
  } catch {
    return ""
  }
}

export function writeConversationStartedAt(
  storage: ConversationSessionStorage | undefined,
  startedAt: string,
  projectId?: string
) {
  if (!storage || Number.isNaN(Date.parse(startedAt))) return

  try {
    storage.setItem(conversationStartedAtKey(projectId), startedAt)
  } catch {
    // The in-memory conversation still works when browser storage is unavailable.
  }
}
