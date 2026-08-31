"use client"

import { useRouter } from "next/navigation"
import Link from "next/link"
import { useEffect, useState } from "react"

import { CommandPaletteHint } from "@/components/command-palette/command-palette-hint"
import type { ProjectRecord } from "@/lib/projects/project"

export function ProjectHome() {
  const router = useRouter()
  const [projects, setProjects] = useState<ProjectRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    void fetch("/api/projects")
      .then(async (response) => {
        if (!response.ok) throw new Error("无法读取项目列表")
        return response.json() as Promise<ProjectRecord[]>
      })
      .then((next) => {
        if (active) setProjects(next)
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "无法读取项目列表")
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  const create = async () => {
    setBusy(true)
    setError("")
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      })
      if (!response.ok) throw new Error("创建项目失败")
      const project = await response.json() as ProjectRecord
      router.push(`/projects/${project.id}`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "创建项目失败")
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-[#090b10] text-white">
      <div className="mx-auto flex min-h-screen w-full max-w-7xl">
        <aside className="hidden w-56 shrink-0 border-r border-white/10 p-6 md:block">
          <p className="text-lg font-semibold tracking-tight">LHY Canvas</p>
          <nav className="mt-10 space-y-1 text-sm text-white/65" aria-label="主页导航">
            <Link className="block rounded-lg bg-white/10 px-3 py-2 text-white" href="/">首页</Link>
            <a className="block rounded-lg px-3 py-2 hover:bg-white/10" href="#projects">项目</a>
            <Link className="block rounded-lg px-3 py-2 hover:bg-white/10" href="/settings">设置</Link>
          </nav>
          <CommandPaletteHint className="mt-8 px-3" />
        </aside>
        <section className="min-w-0 flex-1 px-5 py-8 md:px-10 md:py-12">
          <div className="flex flex-col items-stretch gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.25em] text-white/45">Workspace</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight">项目</h1>
              <p className="mt-2 text-sm text-white/55">选择一个项目继续创作，或从空白画布开始。</p>
            </div>
            <button type="button" className="w-full rounded-lg bg-white px-4 py-2 text-sm font-medium text-black disabled:opacity-50 sm:w-auto" onClick={() => void create()} disabled={busy}>
              {busy ? "正在创建…" : "创建新项目"}
            </button>
          </div>
          {error && <p className="mt-6 rounded-lg border border-red-300/20 bg-red-400/10 px-4 py-3 text-sm text-red-200" role="alert">{error}</p>}
          <div id="projects" className="mt-10">
            <h2 className="text-sm font-medium text-white/75">最近项目</h2>
            {loading ? (
              <p className="mt-4 text-sm text-white/45">正在加载项目…</p>
            ) : projects.length === 0 ? (
              <button type="button" className="mt-4 rounded-xl border border-dashed border-white/20 px-5 py-8 text-sm text-white/55" onClick={() => void create()}>还没有项目，创建第一个项目</button>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {projects.map((project) => (
                  <Link key={project.id} href={`/projects/${project.id}`} className="group rounded-xl border border-white/10 bg-white/[0.04] p-4 transition hover:border-white/25 hover:bg-white/[0.08]">
                    <div className="flex aspect-[16/9] items-center justify-center rounded-lg bg-black/25 text-3xl text-white/25" aria-hidden="true">{project.legacy ? "◈" : "＋"}</div>
                    <div className="mt-4 flex items-center justify-between gap-3">
                      <span className="truncate text-sm font-medium group-hover:text-white">{project.name}</span>
                      <span className="shrink-0 text-xs text-white/40">{project.legacy ? "旧画布" : "项目"}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}
