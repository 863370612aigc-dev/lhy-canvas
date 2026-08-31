import { z } from "zod"

import {
  DEFAULT_IMAGE_GENERATION_SETTINGS,
  imageGenerationSettingsSchema,
  type ImageGenerationSettings,
} from "./image-generation-settings"

/**
 * Storage keys, kept exactly as the canvas already wrote them.
 *
 * Renaming any of these silently resets the preference for everyone who has
 * one stored; see the preserved-identifier table in docs/LHY_LOCAL_GUIDE.md.
 * `imageDefaults` is the only new key here.
 */
export const PREFERENCE_KEYS = {
  snapMode: "asui-canvas:snap-mode",
  agentExecutionMode: "asui-canvas:agent-execution-mode",
  agentSidebarWidth: "asui-canvas:agent-sidebar-width",
  imageDefaults: "asui-canvas:image-generation-defaults",
  usageDailyImageCap: "asui-canvas:usage-daily-image-cap",
} as const

/** Fired after any preference is written, so open canvases can re-read. */
export const PREFERENCES_CHANGED_EVENT = "lhy:preferences-changed"

export const AGENT_SIDEBAR_MIN_WIDTH = 320
export const AGENT_SIDEBAR_MAX_WIDTH = 720

export const agentExecutionModeSchema = z.enum(["confirm", "auto"])
export type AgentExecutionMode = z.infer<typeof agentExecutionModeSchema>

export type CanvasPreferences = {
  /** Snap nodes to alignment guides while dragging. */
  readonly snapMode: boolean
  /** Whether Agent plans run straight through or stop for confirmation. */
  readonly agentExecutionMode: AgentExecutionMode
  readonly agentSidebarWidth: number
  /** Starting settings for a newly created image node. */
  readonly imageDefaults: ImageGenerationSettings
  /** Images per day before the usage page warns. Zero means no cap. */
  readonly usageDailyImageCap: number
}

export const DEFAULT_PREFERENCES: CanvasPreferences = Object.freeze({
  snapMode: true,
  agentExecutionMode: "confirm",
  agentSidebarWidth: 380,
  imageDefaults: DEFAULT_IMAGE_GENERATION_SETTINGS,
  // Off by default: a cap the user did not choose would fire on an ordinary
  // day's work and teach them to ignore the warning.
  usageDailyImageCap: 0,
})

export const USAGE_DAILY_IMAGE_CAP_MAX = 10_000

/** Whole images, never negative, never past the ceiling. */
export function normalizeUsageDailyImageCap(value: unknown): number {
  const parsed =
    typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10)
  if (!Number.isFinite(parsed)) return DEFAULT_PREFERENCES.usageDailyImageCap
  return Math.min(USAGE_DAILY_IMAGE_CAP_MAX, Math.max(0, Math.trunc(parsed)))
}

/**
 * Clamp a stored sidebar width into something usable.
 *
 * A width wider than the window survives a monitor change and would leave the
 * canvas with no room, so it is bounded rather than trusted.
 */
export function normalizeAgentSidebarWidth(
  value: unknown,
  viewportWidth?: number
): number {
  const parsed =
    typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10)
  if (!Number.isFinite(parsed)) return DEFAULT_PREFERENCES.agentSidebarWidth

  const ceiling =
    typeof viewportWidth === "number" && Number.isFinite(viewportWidth)
      ? Math.max(AGENT_SIDEBAR_MIN_WIDTH, Math.min(AGENT_SIDEBAR_MAX_WIDTH, viewportWidth - 240))
      : AGENT_SIDEBAR_MAX_WIDTH

  return Math.round(Math.min(ceiling, Math.max(AGENT_SIDEBAR_MIN_WIDTH, parsed)))
}

/**
 * Turn whatever is in storage into a complete set of preferences.
 *
 * Every field falls back on its own: a value someone hand-edited into nonsense
 * loses only that preference, not the rest of the page.
 */
export function parsePreferences(
  stored: Partial<Record<keyof CanvasPreferences, string | null>>,
  viewportWidth?: number
): CanvasPreferences {
  const executionMode = agentExecutionModeSchema.safeParse(stored.agentExecutionMode)
  const imageDefaults = imageGenerationSettingsSchema.safeParse(
    safeJsonParse(stored.imageDefaults)
  )

  return {
    // Written as "true"/"false"; anything else means the user never chose.
    snapMode: stored.snapMode == null ? DEFAULT_PREFERENCES.snapMode : stored.snapMode !== "false",
    agentExecutionMode: executionMode.success
      ? executionMode.data
      : DEFAULT_PREFERENCES.agentExecutionMode,
    agentSidebarWidth:
      stored.agentSidebarWidth == null
        ? DEFAULT_PREFERENCES.agentSidebarWidth
        : normalizeAgentSidebarWidth(stored.agentSidebarWidth, viewportWidth),
    imageDefaults: imageDefaults.success ? imageDefaults.data : DEFAULT_PREFERENCES.imageDefaults,
    usageDailyImageCap:
      stored.usageDailyImageCap == null
        ? DEFAULT_PREFERENCES.usageDailyImageCap
        : normalizeUsageDailyImageCap(stored.usageDailyImageCap),
  }
}

/** The string a preference is stored as. */
export function serializePreference<K extends keyof CanvasPreferences>(
  key: K,
  value: CanvasPreferences[K]
): string {
  return key === "imageDefaults" ? JSON.stringify(value) : String(value)
}

function safeJsonParse(value: string | null | undefined): unknown {
  if (!value) return undefined
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

function readRaw(): Partial<Record<keyof CanvasPreferences, string | null>> {
  if (typeof window === "undefined") return {}
  try {
    return {
      snapMode: window.localStorage.getItem(PREFERENCE_KEYS.snapMode),
      agentExecutionMode: window.localStorage.getItem(PREFERENCE_KEYS.agentExecutionMode),
      agentSidebarWidth: window.localStorage.getItem(PREFERENCE_KEYS.agentSidebarWidth),
      imageDefaults: window.localStorage.getItem(PREFERENCE_KEYS.imageDefaults),
      usageDailyImageCap: window.localStorage.getItem(PREFERENCE_KEYS.usageDailyImageCap),
    }
  } catch {
    // Private windows and blocked site data both land here; defaults apply.
    return {}
  }
}

export function readPreferences(): CanvasPreferences {
  return parsePreferences(
    readRaw(),
    typeof window === "undefined" ? undefined : window.innerWidth
  )
}

export function writePreference<K extends keyof CanvasPreferences>(
  key: K,
  value: CanvasPreferences[K]
): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(PREFERENCE_KEYS[key], serializePreference(key, value))
  } catch {
    // The choice still applies to this session when storage is unavailable.
  }
  invalidatePreferencesSnapshot()
  window.dispatchEvent(new CustomEvent(PREFERENCES_CHANGED_EVENT))
}

/**
 * A snapshot source for `useSyncExternalStore`.
 *
 * The snapshot is cached because React compares it by identity: reading
 * storage afresh on every call would hand back a new object each time and spin
 * the component. The cache is dropped whenever a write happens here or in
 * another tab, which is also what makes two open canvases agree.
 */
let cachedPreferences: CanvasPreferences | null = null

export function getPreferencesSnapshot(): CanvasPreferences {
  if (!cachedPreferences) cachedPreferences = readPreferences()
  return cachedPreferences
}

/** The server has no storage to read, so it renders the defaults. */
export function getPreferencesServerSnapshot(): CanvasPreferences {
  return DEFAULT_PREFERENCES
}

export function invalidatePreferencesSnapshot(): void {
  cachedPreferences = null
}

export function subscribePreferences(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {}

  const handle = () => {
    invalidatePreferencesSnapshot()
    onChange()
  }
  window.addEventListener(PREFERENCES_CHANGED_EVENT, handle)
  // `storage` only fires in *other* tabs, which is exactly the case the
  // in-page event cannot cover.
  window.addEventListener("storage", handle)
  return () => {
    window.removeEventListener(PREFERENCES_CHANGED_EVENT, handle)
    window.removeEventListener("storage", handle)
  }
}
