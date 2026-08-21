export const AGENT_SIDEBAR_MIN_WIDTH = 360
export const AGENT_SIDEBAR_MAX_WIDTH = 820
export const AGENT_SIDEBAR_DEFAULT_WIDTH = 440

export function agentSidebarMaxWidth(viewportWidth: number) {
  return Math.max(
    AGENT_SIDEBAR_MIN_WIDTH,
    Math.min(AGENT_SIDEBAR_MAX_WIDTH, viewportWidth - 320)
  )
}

export function clampAgentSidebarWidth(width: number, viewportWidth: number) {
  const usableMaximum = agentSidebarMaxWidth(viewportWidth)
  return Math.round(
    Math.min(Math.max(width, AGENT_SIDEBAR_MIN_WIDTH), usableMaximum)
  )
}

export function agentSidebarWidthFromPointer(clientX: number, viewportWidth: number) {
  return clampAgentSidebarWidth(viewportWidth - clientX, viewportWidth)
}

export function parseAgentSidebarWidth(value: string | null, viewportWidth: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0
    ? clampAgentSidebarWidth(parsed, viewportWidth)
    : clampAgentSidebarWidth(AGENT_SIDEBAR_DEFAULT_WIDTH, viewportWidth)
}
