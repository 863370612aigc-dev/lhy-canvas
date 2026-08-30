"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import {
  clampSelection,
  isNodeSearchHotkey,
  moveSelection,
  resolvePaletteKey,
} from "@/lib/canvas/command-palette/keys"
import {
  searchCanvasNodes,
  type NodeSearchResult,
  type SearchableNode,
} from "@/lib/canvas/node-search/search"

/**
 * How the toolbar asks for the search panel.
 *
 * The panel owns its own open state, and the toolbar renders inside tldraw's
 * own component tree, so an event is the seam that does not require threading
 * a callback through it. The chord stays the primary way in; the button is
 * what tells anyone who has not read the docs that the chord exists.
 */
export const OPEN_NODE_SEARCH_EVENT = "lhy:open-node-search"

function highlight(text: string, range: readonly [number, number] | null) {
  if (!range) return text
  const characters = [...text]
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
 * Find a node on the canvas by what it says, and go to it.
 *
 * The node list is snapshotted when the panel opens rather than read on every
 * keystroke: walking every shape on a large canvas per character would make
 * typing stutter, and the canvas does not change while someone is typing into
 * this box.
 */
export function CanvasNodeSearch({
  getNodes,
  onJump,
}: {
  readonly getNodes: () => SearchableNode[]
  readonly onJump: (nodeId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const [nodes, setNodes] = useState<readonly SearchableNode[]>([])
  const inputRef = useRef<HTMLInputElement>(null)

  const results = useMemo(() => searchCanvasNodes({ nodes, query }), [nodes, query])
  const activeIndex = clampSelection(selected, results.length)
  const active: NodeSearchResult | undefined = results[activeIndex]

  const close = useCallback(() => {
    setOpen(false)
    setQuery("")
    setSelected(0)
  }, [])

  const jump = useCallback(
    (result: NodeSearchResult) => {
      onJump(result.node.nodeId)
      close()
    },
    [close, onJump]
  )

  const openSearch = useCallback(() => {
    setNodes(getNodes())
    setQuery("")
    setSelected(0)
    setOpen(true)
  }, [getNodes])

  useEffect(() => {
    const onRequest = () => openSearch()
    window.addEventListener(OPEN_NODE_SEARCH_EVENT, onRequest)
    return () => window.removeEventListener(OPEN_NODE_SEARCH_EVENT, onRequest)
  }, [openSearch])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isNodeSearchHotkey(event)) {
        event.preventDefault()
        if (open) {
          close()
          return
        }
        openSearch()
        return
      }

      const action = resolvePaletteKey(event, { open })
      if (!action || action === "open") return
      event.preventDefault()
      if (action === "close") {
        close()
        return
      }
      if (action === "run") {
        if (active) jump(active)
        return
      }
      setSelected((current) => moveSelection(current, action, results.length))
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [active, close, jump, open, openSearch, results.length])

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="搜索画布节点"
      className="absolute right-5 top-5 z-40 w-[min(400px,calc(100vw-40px))] overflow-hidden rounded-2xl border border-white/12 bg-[#17171c]/95 shadow-[0_18px_60px_rgb(0_0_0/0.5)] backdrop-blur-xl"
    >
      <div className="flex items-center gap-2.5 border-b border-white/[0.08] px-3.5">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="canvas-node-search-list"
          aria-label="搜索画布节点"
          aria-activedescendant={active ? `node-result-${activeIndex}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="搜索节点内容或类型…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setSelected(0)
          }}
          className="h-11 flex-1 bg-transparent text-[14px] text-white/90 outline-none placeholder:text-white/25"
        />
        <span className="shrink-0 text-[11.5px] tabular-nums text-white/30">
          {query.trim() ? `${results.length}` : ""}
        </span>
        <button
          type="button"
          aria-label="关闭搜索"
          onClick={close}
          className="shrink-0 rounded px-1.5 text-[15px] leading-none text-white/35 transition-colors hover:text-white/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        >
          ×
        </button>
      </div>

      {!query.trim() ? (
        <p className="px-3.5 py-6 text-[12.5px] leading-relaxed text-white/35">
          输入提示词里的字，或者「图片」「视频」「脚本」这样的类型名。
        </p>
      ) : results.length === 0 ? (
        <p className="px-3.5 py-6 text-[12.5px] text-white/35">没有找到匹配的节点。</p>
      ) : (
        <ul
          id="canvas-node-search-list"
          role="listbox"
          aria-label="搜索结果"
          className="max-h-[46vh] overflow-y-auto py-1.5"
        >
          {results.map((result, index) => (
            <li
              key={result.node.nodeId}
              id={`node-result-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              onMouseMove={() => setSelected(index)}
              onClick={() => jump(result)}
              className={`mx-1.5 flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 ${
                index === activeIndex ? "bg-white/[0.1]" : ""
              }`}
            >
              <span className="shrink-0 rounded border border-white/12 px-1.5 py-0.5 text-[10.5px] text-white/40">
                {result.kindLabel}
              </span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-white/80">
                {highlight(result.snippet, result.range)}
              </span>
              {result.node.ready === false ? (
                <span className="shrink-0 text-[10.5px] text-amber-300/70">未完成</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
