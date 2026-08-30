import { describe, expect, it } from "vitest"

import { DEFAULT_IMAGE_GENERATION_SETTINGS } from "./image-generation-settings"
import {
  AGENT_SIDEBAR_MAX_WIDTH,
  AGENT_SIDEBAR_MIN_WIDTH,
  DEFAULT_PREFERENCES,
  PREFERENCE_KEYS,
  USAGE_DAILY_IMAGE_CAP_MAX,
  normalizeAgentSidebarWidth,
  normalizeUsageDailyImageCap,
  parsePreferences,
  serializePreference,
} from "./preferences"

describe("preference storage keys", () => {
  it("keeps the keys the canvas already wrote", () => {
    // Renaming any of these silently resets the preference for anyone who has
    // one stored.
    expect(PREFERENCE_KEYS.snapMode).toBe("asui-canvas:snap-mode")
    expect(PREFERENCE_KEYS.agentExecutionMode).toBe("asui-canvas:agent-execution-mode")
    expect(PREFERENCE_KEYS.agentSidebarWidth).toBe("asui-canvas:agent-sidebar-width")
  })
})

describe("parsing stored preferences", () => {
  it("falls back to defaults when nothing is stored", () => {
    expect(parsePreferences({})).toEqual(DEFAULT_PREFERENCES)
  })

  it("keeps snapping on unless it was explicitly turned off", () => {
    // The canvas has always written "true"/"false" and treated anything else
    // as "never chosen".
    expect(parsePreferences({ snapMode: "false" }).snapMode).toBe(false)
    expect(parsePreferences({ snapMode: "true" }).snapMode).toBe(true)
    expect(parsePreferences({ snapMode: "nonsense" }).snapMode).toBe(true)
    expect(parsePreferences({ snapMode: null }).snapMode).toBe(true)
  })

  it("accepts only the two real execution modes", () => {
    expect(parsePreferences({ agentExecutionMode: "auto" }).agentExecutionMode).toBe("auto")
    expect(parsePreferences({ agentExecutionMode: "confirm" }).agentExecutionMode).toBe("confirm")
    expect(parsePreferences({ agentExecutionMode: "yolo" }).agentExecutionMode).toBe("confirm")
  })

  it("loses only the broken preference, never the rest", () => {
    // A value someone hand-edited into nonsense must not take the page down
    // with it.
    const parsed = parsePreferences({
      snapMode: "false",
      agentExecutionMode: "auto",
      imageDefaults: "{ not json",
    })
    expect(parsed.snapMode).toBe(false)
    expect(parsed.agentExecutionMode).toBe("auto")
    expect(parsed.imageDefaults).toEqual(DEFAULT_IMAGE_GENERATION_SETTINGS)
  })

  it("restores stored image defaults", () => {
    const stored = JSON.stringify({
      quality: "high",
      resolution: "2K",
      aspectRatio: "16:9",
      count: 4,
    })
    expect(parsePreferences({ imageDefaults: stored }).imageDefaults).toEqual({
      quality: "high",
      resolution: "2K",
      aspectRatio: "16:9",
      count: 4,
    })
  })

  it("rejects image defaults that are not a real settings shape", () => {
    const stored = JSON.stringify({ quality: "ultra", resolution: "8K", count: 99 })
    expect(parsePreferences({ imageDefaults: stored }).imageDefaults).toEqual(
      DEFAULT_IMAGE_GENERATION_SETTINGS
    )
  })
})

describe("agent sidebar width", () => {
  it("keeps a sensible stored width", () => {
    expect(normalizeAgentSidebarWidth(420, 1600)).toBe(420)
  })

  it("never lets the sidebar squeeze the canvas out", () => {
    // A width stored on a wide monitor survives the move to a laptop.
    expect(normalizeAgentSidebarWidth(2000, 1000)).toBeLessThanOrEqual(1000 - 240)
  })

  it("keeps the sidebar usable at the bottom end", () => {
    expect(normalizeAgentSidebarWidth(40, 1600)).toBe(AGENT_SIDEBAR_MIN_WIDTH)
  })

  it("caps at the maximum when the viewport is unknown", () => {
    expect(normalizeAgentSidebarWidth(5000)).toBe(AGENT_SIDEBAR_MAX_WIDTH)
  })

  it("falls back for a value that is not a number at all", () => {
    expect(normalizeAgentSidebarWidth("wide")).toBe(DEFAULT_PREFERENCES.agentSidebarWidth)
    expect(normalizeAgentSidebarWidth(null)).toBe(DEFAULT_PREFERENCES.agentSidebarWidth)
  })

  it("reads the string localStorage actually returns", () => {
    expect(normalizeAgentSidebarWidth("420", 1600)).toBe(420)
  })
})

describe("serializing preferences", () => {
  it("writes scalars the way the canvas already reads them", () => {
    expect(serializePreference("snapMode", false)).toBe("false")
    expect(serializePreference("agentExecutionMode", "auto")).toBe("auto")
    expect(serializePreference("agentSidebarWidth", 420)).toBe("420")
  })

  it("round-trips image defaults through storage", () => {
    const value = {
      quality: "high",
      resolution: "4K",
      aspectRatio: "3:2",
      count: 2,
    } as const
    const written = serializePreference("imageDefaults", value)
    expect(parsePreferences({ imageDefaults: written }).imageDefaults).toEqual(value)
  })
})

describe("the daily image cap", () => {
  it("is off until the user sets one", () => {
    expect(parsePreferences({}).usageDailyImageCap).toBe(0)
  })

  it("reads back a stored cap", () => {
    expect(parsePreferences({ usageDailyImageCap: "120" }).usageDailyImageCap).toBe(120)
  })

  it("keeps a hand-edited value inside something usable", () => {
    // The cap is typed into a number field and also lives in storage anyone
    // can edit; a negative or fractional cap must not reach the progress bar.
    expect(normalizeUsageDailyImageCap("-40")).toBe(0)
    expect(normalizeUsageDailyImageCap("12.9")).toBe(12)
    expect(normalizeUsageDailyImageCap("999999")).toBe(USAGE_DAILY_IMAGE_CAP_MAX)
    expect(normalizeUsageDailyImageCap("abc")).toBe(0)
  })

  it("loses only the cap when the cap is nonsense", () => {
    const preferences = parsePreferences({ usageDailyImageCap: "abc", snapMode: "false" })
    expect(preferences.usageDailyImageCap).toBe(0)
    expect(preferences.snapMode).toBe(false)
  })
})
