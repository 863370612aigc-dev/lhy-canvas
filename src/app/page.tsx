"use client"

import dynamic from "next/dynamic"
import Image from "next/image"

const AiCanvas = dynamic(
  () => import("@/components/canvas/ai-canvas").then((module) => module.AiCanvas),
  {
    ssr: false,
    loading: () => (
      <main className="flex min-h-screen items-center justify-center bg-muted text-foreground">
        <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/30 px-4 py-3 shadow-2xl shadow-black/20">
          <Image
            src="/brand/logo-badge.png"
            alt=""
            width={44}
            height={44}
            className="size-11 rounded-xl"
            priority
          />
          <div>
            <p className="text-sm font-semibold tracking-tight">LHY Canvas</p>
            <p className="mt-0.5 text-xs text-muted-foreground">正在准备无限画布…</p>
          </div>
        </div>
      </main>
    ),
  }
)

export default function Home() {
  return <AiCanvas />
}
