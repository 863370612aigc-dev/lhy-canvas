import { describe, expect, it } from "vitest"

import {
  AGENT_SIDEBAR_DEFAULT_WIDTH,
  agentSidebarMaxWidth,
  agentSidebarWidthFromPointer,
  clampAgentSidebarWidth,
  parseAgentSidebarWidth,
} from "./agent-sidebar-layout"

describe("agent sidebar layout", () => {
  it("clamps pointer-resized widths to the usable viewport", () => {
    expect(clampAgentSidebarWidth(120, 1440)).toBe(360)
    expect(clampAgentSidebarWidth(520, 1440)).toBe(520)
    expect(clampAgentSidebarWidth(1400, 1440)).toBe(820)
  })

  it("restores only finite saved widths", () => {
    expect(parseAgentSidebarWidth("512", 1440)).toBe(512)
    expect(parseAgentSidebarWidth("broken", 1440)).toBe(AGENT_SIDEBAR_DEFAULT_WIDTH)
  })

  it("measures a flush right rail from the pointer to the viewport edge", () => {
    expect(agentSidebarWidthFromPointer(1000, 1440)).toBe(440)
    expect(agentSidebarWidthFromPointer(1320, 1440)).toBe(360)
  })

  it("reports the same viewport-aware maximum used by pointer and keyboard resize", () => {
    expect(agentSidebarMaxWidth(1440)).toBe(820)
    expect(agentSidebarMaxWidth(768)).toBe(448)
    expect(agentSidebarMaxWidth(600)).toBe(360)
  })
})
