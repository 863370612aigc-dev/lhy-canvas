"use client"

import { useRouter } from "next/navigation"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import {
  clampSelection,
  moveSelection,
  resolvePaletteKey,
  type PaletteKeyAction,
} from "@/lib/canvas/command-palette/keys"
import {
  COMMAND_RECENTS_KEY,
  parseRecentIds,
  rankCommands,
  rememberCommand,
} from "@/lib/canvas/command-palette/rank"
import {
  buildCommandRegistry,
  type PaletteCommand,
  type PaletteProject,
} from "@/lib/canvas/command-palette/registry"
import {
  getPreferencesServerSnapshot,
  getPreferencesSnapshot,
  subscribePreferences,
  writePreference,
  type CanvasPreferences,
} from "@/lib/canvas/preferences"

const RESULT_LIMIT = 40

function readRecents(): string[] {
  if (typeof window === "undefined") return []
  try {
    return parseRecentIds(window.localStorage.getItem(COMMAND_RECENTS_KEY))
  } catch {
    return []
  }
}

function writeRecents(ids: readonly string[]) {
  try {
    window.localStorage.setItem(COMMAND_RECENTS_KEY, JSON.stringify(ids))
  } catch {
    // The order still holds for this session when storage is unavailable.
  }
}

/**
 * Underline the part of the label the query matched.
 *
 * Sliced by code point, because that is the unit `matchCommand` reports the
 * range in — and because a project name with an emoji in it would otherwise
 * lose half a character to the cut.
 */
function highlight(label: string, range: readonly [number, number] | null) {
  if (!range) return label
  const characters = [...label]
  return (
    <>
      {characters.slice(0, range[0]).join("")}
      <mark className="bg-transparent text-white underline decoration-white/40 underline-offset-2">
        {characters.slice(range[0], range[1]).join("")}
      </mark>
      {characters.slice(range[1]).join("")}
    </>
  )
}

/**
 * ⌘K — reach anything by typing its name.
 *
 * The palette is mounted once per page rather than per feature, because a
 * shortcut that works on some screens and not others is worse than no shortcut:
 * the user has to remember where they are before pressing it.
 *
 * All the judgement lives in `@/lib/canvas/command-palette` — what matches,
 * what outranks what, what a keypress means, what is worth offering. This file
 * is the wiring: it owns focus, the open flag, and turning a chosen command's
 * action into a real effect.
 */
export function CommandPalette() {
  const router = useRouter()
  const preferences = useSyncExternalStore(
    subscribePreferences,
    getPreferencesSnapshot,
    getPreferencesServerSnapshot
  )

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const [projects, setProjects] = useState<readonly PaletteProject[]>([])
  const [recents, setRecents] = useState<readonly string[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const commands = useMemo(
    () => buildCommandRegistry({ preferences, projects }),
    [preferences, projects]
  )
  const results = useMemo(
    () => rankCommands({ commands, query, recentIds: recents, limit: RESULT_LIMIT }),
    [commands, query, recents]
  )

  const active = results[clampSelection(selected, results.length)]

  const run = useCallback(
    (command: PaletteCommand) => {
      setOpen(false)
      setQuery("")
      setRecents((current) => {
        const next = rememberCommand(current, command.id)
        writeRecents(next)
        return next
      })

      const action = command.action
      if (action.kind === "navigate") {
        router.push(action.href)
        return
      }
      if (action.kind === "preference") {
        for (const [key, value] of Object.entries(action.patch)) {
          writePreference(
            key as keyof CanvasPreferences,
            value as CanvasPreferences[keyof CanvasPreferences]
          )
        }
        return
      }
      void fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((project: { id?: string } | null) => {
          if (project?.id) router.push(`/projects/${project.id}`)
        })
        .catch(() => {
          // Creation failed; the home page reports it properly. Silently
          // navigating somewhere else would be worse than staying put.
        })
    },
    [router]
  )

  const apply = useCallback(
    (action: PaletteKeyAction) => {
      if (action === "close") {
        setOpen(false)
        return
      }
      if (action === "open") {
        setOpen(true)
        setQuery("")
        setSelected(0)
        // Read on open rather than in an effect: another tab may have run a
        // command since this page loaded, and opening is the one moment the
        // order actually matters.
        setRecents(readRecents())
        return
      }
      if (action === "run") {
        if (active) run(active.command)
        return
      }
      setSelected((current) => moveSelection(current, action, results.length))
    },
    [active, results.length, run]
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = resolvePaletteKey(event, { open })
      if (!action) return
      event.preventDefault()
      apply(action)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [apply, open])

  // The list is only worth fetching once someone opens the palette, and only
  // once: a project created elsewhere shows up the next time the page loads.
  useEffect(() => {
    if (!open || projects.length > 0) return
    const controller = new AbortController()
    fetch("/api/projects", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : []))
      .then((next: PaletteProject[]) => {
        if (!controller.signal.aborted && Array.isArray(next)) setProjects(next)
      })
      .catch(() => {
        // Without the list the palette still reaches settings and preferences.
      })
    return () => controller.abort()
  }, [open, projects.length])

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  // Keep the highlighted row on screen as the arrows walk past the fold.
  useEffect(() => {
    if (!open) return
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" })
  }, [open, selected, results.length])

  if (!open) return null

  const activeIndex = clampSelection(selected, results.length)

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-[12vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setOpen(false)
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/12 bg-[#17171c] shadow-[0_24px_80px_rgb(0_0_0/0.55)]"
      >
        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4">
          <span aria-hidden="true" className="text-[15px] text-white/30">
            ⌘
          </span>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-label="搜索命令"
            aria-activedescendant={active ? `command-${activeIndex}` : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder="搜索命令、项目与设置…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelected(0)
            }}
            className="h-12 flex-1 bg-transparent text-[15px] text-white/90 outline-none placeholder:text-white/25"
          />
          <kbd className="rounded border border-white/12 px-1.5 py-0.5 text-[11px] text-white/35">
            esc
          </kbd>
        </div>

        {results.length === 0 ? (
          <p className="px-4 py-10 text-center text-[13px] text-white/35">
            没有匹配的命令。
          </p>
        ) : (
          <ul
            id="command-palette-list"
            ref={listRef}
            role="listbox"
            aria-label="命令"
            className="max-h-[52vh] overflow-y-auto py-1.5"
          >
            {results.map((result, index) => {
              const isActive = index === activeIndex
              return (
                <li
                  key={result.command.id}
                  id={`command-${index}`}
                  role="option"
                  aria-selected={isActive}
                  onMouseMove={() => setSelected(index)}
                  onClick={() => run(result.command)}
                  className={`mx-1.5 flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 ${
                    isActive ? "bg-white/[0.1]" : ""
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate text-[13.5px] text-white/85">
                    {highlight(result.command.label, result.range)}
                  </span>
                  {result.command.hint ? (
                    <span className="shrink-0 font-mono text-[11.5px] text-white/30">
                      {result.command.hint}
                    </span>
                  ) : null}
                  <span className="shrink-0 text-[11.5px] text-white/25">
                    {result.command.section}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
