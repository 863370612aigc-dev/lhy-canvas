"use client"

import Link from "next/link"
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"

import {
  IMAGE_ASPECT_RATIO_OPTIONS,
  IMAGE_COUNT_OPTIONS,
  IMAGE_QUALITY_OPTIONS,
  IMAGE_RESOLUTION_OPTIONS,
  type ImageAspectRatio,
  type ImageCount,
  type ImageQuality,
  type ImageResolution,
} from "@/lib/canvas/image-generation-settings"
import {
  AGENT_SIDEBAR_MAX_WIDTH,
  AGENT_SIDEBAR_MIN_WIDTH,
  USAGE_DAILY_IMAGE_CAP_MAX,
  getPreferencesServerSnapshot,
  getPreferencesSnapshot,
  normalizeUsageDailyImageCap,
  subscribePreferences,
  writePreference,
  type CanvasPreferences,
} from "@/lib/canvas/preferences"
import { describeRequestScale } from "@/lib/canvas/request-scale"
import { CommandPaletteHint } from "@/components/command-palette/command-palette-hint"
import { UsagePanel } from "./usage-panel"
import {
  SettingsFact,
  SettingsGroup,
  SettingsRow,
  SettingsSegmented,
  SettingsToggle,
} from "./settings-primitives"

const SECTIONS = [
  { id: "canvas", label: "画布" },
  { id: "generation", label: "生成默认值" },
  { id: "usage", label: "用量" },
  { id: "agent", label: "Agent" },
  { id: "connections", label: "连接与模型" },
  { id: "storage", label: "存储与备份" },
] as const

const QUALITY_LABELS: Record<ImageQuality, string> = {
  low: "低",
  standard: "标准",
  high: "高",
}

export function SettingsView() {
  // Preferences live in localStorage, which the server cannot see. Subscribing
  // rather than copying into state keeps this page, an open canvas and a
  // second tab all showing the same values.
  const preferences = useSyncExternalStore(
    subscribePreferences,
    getPreferencesSnapshot,
    getPreferencesServerSnapshot
  )
  const [activeSection, setActiveSection] = useState<string>(SECTIONS[0].id)
  const contentRef = useRef<HTMLDivElement>(null)

  const update = useCallback(
    <K extends keyof CanvasPreferences>(key: K, value: CanvasPreferences[K]) => {
      writePreference(key, value)
    },
    []
  )

  const updateImageDefaults = useCallback(
    (patch: Partial<CanvasPreferences["imageDefaults"]>) => {
      writePreference("imageDefaults", { ...getPreferencesSnapshot().imageDefaults, ...patch })
    },
    []
  )

  // Highlight whichever section the reader has actually reached.
  useEffect(() => {
    const root = contentRef.current
    if (!root) return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (visible?.target.id) setActiveSection(visible.target.id)
      },
      { rootMargin: "-96px 0px -70% 0px", threshold: 0 }
    )
    for (const section of SECTIONS) {
      const element = document.getElementById(section.id)
      if (element) observer.observe(element)
    }
    return () => observer.disconnect()
  }, [])

  const scale = describeRequestScale({
    mode: "image",
    count: preferences.imageDefaults.count,
    resolution: preferences.imageDefaults.resolution,
    quality: preferences.imageDefaults.quality,
  })

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[var(--background)]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-5 md:px-8">
          <Link
            href="/"
            className="rounded-md px-2 py-1 text-[13px] text-white/55 transition-colors hover:text-white/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          >
            ← 返回项目
          </Link>
          <span aria-hidden="true" className="h-4 w-px bg-white/15" />
          <h1 className="text-[14px] font-semibold tracking-tight">设置</h1>
          <CommandPaletteHint className="ml-auto hidden sm:inline-flex" />
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-6xl gap-10 px-5 py-8 md:px-8 md:py-12">
        <nav
          aria-label="设置分区"
          className="sticky top-24 hidden h-fit w-44 shrink-0 lg:block"
        >
          <ul className="space-y-0.5">
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  aria-current={activeSection === section.id ? "true" : undefined}
                  className={`block rounded-lg px-3 py-2 text-[13.5px] transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] motion-reduce:transition-none ${
                    activeSection === section.id
                      ? "bg-white/[0.08] font-medium text-white"
                      : "text-white/50 hover:text-white/80"
                  }`}
                >
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <main ref={contentRef} className="min-w-0 flex-1">
          <div id="canvas" className="scroll-mt-24">
            <SettingsGroup title="画布">
              <SettingsRow
                label="节点吸附"
                description="拖动节点时对齐到邻近节点的边缘与中线。"
                control={
                  <SettingsToggle
                    label="节点吸附"
                    checked={preferences.snapMode}
                    onChange={(next) => update("snapMode", next)}
                  />
                }
              />
            </SettingsGroup>
          </div>

          <div id="generation" className="scroll-mt-24">
            <SettingsGroup
              title="生成默认值"
              description="新建图片节点时的初始设置。已存在的节点保留各自的设置，不受影响。"
            >
              <SettingsRow
                label="张数"
                description="一次生成多张会连续发起多次请求，用量与耗时按倍数计。"
                control={
                  <SettingsSegmented
                    label="默认张数"
                    value={preferences.imageDefaults.count}
                    options={IMAGE_COUNT_OPTIONS.map((count) => ({
                      value: count as ImageCount,
                      label: `${count} 张`,
                    }))}
                    onChange={(count) => updateImageDefaults({ count })}
                  />
                }
              />
              <SettingsRow
                label="画质"
                control={
                  <SettingsSegmented
                    label="默认画质"
                    value={preferences.imageDefaults.quality}
                    options={IMAGE_QUALITY_OPTIONS.map((quality) => ({
                      value: quality as ImageQuality,
                      label: QUALITY_LABELS[quality],
                    }))}
                    onChange={(quality) => updateImageDefaults({ quality })}
                  />
                }
              />
              <SettingsRow
                label="分辨率"
                control={
                  <SettingsSegmented
                    label="默认分辨率"
                    value={preferences.imageDefaults.resolution}
                    options={IMAGE_RESOLUTION_OPTIONS.map((resolution) => ({
                      value: resolution as ImageResolution,
                      label: resolution,
                    }))}
                    onChange={(resolution) => updateImageDefaults({ resolution })}
                  />
                }
              />
              <SettingsRow
                label="画幅比例"
                htmlFor="settings-aspect-ratio"
                control={
                  <select
                    id="settings-aspect-ratio"
                    aria-label="默认画幅比例"
                    value={preferences.imageDefaults.aspectRatio}
                    onChange={(event) =>
                      updateImageDefaults({
                        aspectRatio: event.target.value as ImageAspectRatio,
                      })
                    }
                    className="h-8 min-w-[92px] rounded-lg border border-white/10 bg-white/[0.06] px-2.5 text-[13px] text-white/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
                  >
                    {IMAGE_ASPECT_RATIO_OPTIONS.map((ratio) => (
                      <option key={ratio} value={ratio} className="bg-[#18181d]">
                        {ratio}
                      </option>
                    ))}
                  </select>
                }
              />
              <SettingsRow
                label="这些默认值意味着"
                description="新节点在不做任何修改时，一次生成的规模。"
                control={<SettingsFact value={scale.summary} />}
              />
            </SettingsGroup>
          </div>

          <div id="usage" className="scroll-mt-24">
            <SettingsGroup
              title="用量"
              description="每一次发往模型服务的生成请求都会在本机留下一行记录。台账不会离开这台机器。"
            >
              <SettingsRow
                label="每日图片提醒"
                htmlFor="settings-usage-cap"
                description="今天生成的图片超过这个数量时，下方进度条会变色提醒。填 0 表示不提醒。"
                control={
                  <div className="flex items-center gap-2">
                    <input
                      id="settings-usage-cap"
                      type="number"
                      min={0}
                      max={USAGE_DAILY_IMAGE_CAP_MAX}
                      step={10}
                      value={preferences.usageDailyImageCap}
                      aria-label="每日图片提醒阈值"
                      onChange={(event) =>
                        update(
                          "usageDailyImageCap",
                          normalizeUsageDailyImageCap(event.target.value)
                        )
                      }
                      className="h-8 w-24 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 text-[13px] text-white/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
                    />
                    <SettingsFact value="张 / 天" />
                  </div>
                }
              />
            </SettingsGroup>
            <div className="-mt-6 mb-10">
              <UsagePanel dailyImageCap={preferences.usageDailyImageCap} />
            </div>
          </div>

          <div id="agent" className="scroll-mt-24">
            <SettingsGroup title="Agent">
              <SettingsRow
                label="执行方式"
                description="「先确认」会在编译出提示词后停下等你过目；「直接执行」编译完就开始生成。"
                control={
                  <SettingsSegmented
                    label="Agent 执行方式"
                    value={preferences.agentExecutionMode}
                    options={[
                      { value: "confirm" as const, label: "先确认" },
                      { value: "auto" as const, label: "直接执行" },
                    ]}
                    onChange={(mode) => update("agentExecutionMode", mode)}
                  />
                }
              />
              <SettingsRow
                label="侧栏宽度"
                htmlFor="settings-sidebar-width"
                description={`${AGENT_SIDEBAR_MIN_WIDTH}–${AGENT_SIDEBAR_MAX_WIDTH} 像素。也可以直接拖动侧栏边缘调整。`}
                control={
                  <div className="flex items-center gap-3">
                    <input
                      id="settings-sidebar-width"
                      type="range"
                      min={AGENT_SIDEBAR_MIN_WIDTH}
                      max={AGENT_SIDEBAR_MAX_WIDTH}
                      step={10}
                      value={preferences.agentSidebarWidth}
                      aria-label="Agent 侧栏宽度"
                      onChange={(event) =>
                        update("agentSidebarWidth", Number(event.target.value))
                      }
                      className="h-1 w-36 cursor-pointer appearance-none rounded-full bg-white/15 accent-[var(--primary)]"
                    />
                    <SettingsFact value={`${preferences.agentSidebarWidth}px`} />
                  </div>
                }
              />
            </SettingsGroup>
          </div>

          <div id="connections" className="scroll-mt-24">
            <SettingsGroup
              title="连接与模型"
              description="API 连接仍在画布内的配置面板中管理，因为连接测试需要读取当前画布的运行环境。"
            >
              <SettingsRow
                label="API 连接工作台"
                description="新建与切换 Google AI Studio、Vertex、OpenRouter 等连接，拉取模型目录，检测模型可用性。"
                control={
                  <Link
                    href="/"
                    className="inline-flex h-8 items-center rounded-lg border border-white/12 bg-white/[0.06] px-3 text-[13px] font-medium text-white/85 transition-colors hover:bg-white/[0.1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                  >
                    在画布中打开
                  </Link>
                }
              />
              <SettingsRow
                label="API Key 的存放位置"
                description="Key 只保存在当前浏览器标签的 sessionStorage，关闭标签即失效，不会写入项目文件。"
                control={<SettingsFact value="sessionStorage" />}
              />
            </SettingsGroup>
          </div>

          <div id="storage" className="scroll-mt-24">
            <SettingsGroup
              title="存储与备份"
              description="以下为当前固定策略，尚不可在界面中调整。"
            >
              <SettingsRow
                label="自动备份"
                description="画布成功保存出新版本后触发，最多每 10 分钟合并一次。"
                control={<SettingsFact value="最多每 10 分钟" />}
              />
              <SettingsRow
                label="自动备份保留"
                description="手动备份与「恢复前安全副本」不参与轮换，不会被自动删除。"
                control={<SettingsFact value="最新 5 份" />}
              />
              <SettingsRow
                label="备份存储上限"
                description="三类备份共用这一上限。"
                control={<SettingsFact value="5 GiB" />}
              />
              <SettingsRow
                label="数据目录"
                description="画布、素材与备份的存放位置，可用 LHY_CANVAS_DATA_DIR 覆盖。"
                control={<SettingsFact value="%LOCALAPPDATA%\\LHY Canvas" />}
              />
            </SettingsGroup>
          </div>

          <p className="px-1 pb-4 text-[12.5px] leading-relaxed text-white/35">
            设置保存在本浏览器中，修改后立即生效，无需保存。清除站点数据会将其恢复为默认值。
          </p>
        </main>
      </div>
    </div>
  )
}
