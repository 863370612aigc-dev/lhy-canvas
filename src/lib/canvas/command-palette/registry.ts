import {
  IMAGE_COUNT_OPTIONS,
  IMAGE_QUALITY_OPTIONS,
  IMAGE_RESOLUTION_OPTIONS,
  type ImageQuality,
} from "../image-generation-settings"
import type { CanvasPreferences } from "../preferences"

export type CommandAction =
  | { readonly kind: "navigate"; readonly href: string }
  | { readonly kind: "preference"; readonly patch: Partial<CanvasPreferences> }
  | { readonly kind: "create-project" }

export type PaletteCommand = {
  readonly id: string
  /** What running it does, phrased as the outcome. */
  readonly label: string
  readonly section: string
  readonly keywords?: readonly string[]
  /** Shown on the right of the row: the current value, a path, a shortcut. */
  readonly hint?: string
  readonly action: CommandAction
}

export type PaletteProject = { readonly id: string; readonly name: string }

const QUALITY_LABELS: Record<ImageQuality, string> = {
  low: "低",
  standard: "标准",
  high: "高",
}

const SETTINGS_SECTIONS = [
  { id: "canvas", label: "画布", keywords: ["canvas", "snap"] },
  { id: "generation", label: "生成默认值", keywords: ["generation", "defaults"] },
  { id: "usage", label: "用量", keywords: ["usage", "spend", "quota"] },
  { id: "agent", label: "Agent", keywords: ["agent"] },
  { id: "connections", label: "连接与模型", keywords: ["connections", "models", "api"] },
  { id: "storage", label: "存储与备份", keywords: ["storage", "backup"] },
] as const

/**
 * Every command the palette can offer, in the order it prefers them.
 *
 * Two rules run through the whole list.
 *
 * A command is named by **what it does**, not by what it is: "关闭节点吸附",
 * never "节点吸附". A palette row is a button, and a button labelled with a
 * noun makes the user guess which way it will go.
 *
 * A command that would change nothing is **not offered**. Listing "默认生成
 * 1 张" while the default is already one image fills the palette with rows
 * that do nothing, and the user learns that pressing Enter is a coin flip.
 *
 * The registry stays pure — it returns what to do, not how — so the ordering
 * and the phrasing can be tested without a browser.
 */
export function buildCommandRegistry(input: {
  readonly preferences: CanvasPreferences
  readonly projects?: readonly PaletteProject[]
}): PaletteCommand[] {
  const { preferences } = input
  const commands: PaletteCommand[] = []

  for (const project of input.projects ?? []) {
    commands.push({
      id: `project:${project.id}`,
      label: `打开项目 ${project.name}`,
      section: "项目",
      keywords: ["open project", project.name],
      action: { kind: "navigate", href: `/projects/${project.id}` },
    })
  }

  commands.push({
    id: "project:new",
    label: "创建新项目",
    section: "项目",
    keywords: ["new project", "create"],
    action: { kind: "create-project" },
  })

  commands.push({
    id: "nav:home",
    label: "回到项目首页",
    section: "导航",
    keywords: ["home", "projects"],
    hint: "/",
    action: { kind: "navigate", href: "/" },
  })

  for (const section of SETTINGS_SECTIONS) {
    commands.push({
      id: `nav:settings:${section.id}`,
      label: `打开设置 · ${section.label}`,
      section: "导航",
      keywords: ["settings", ...section.keywords],
      hint: `/settings#${section.id}`,
      action: { kind: "navigate", href: `/settings#${section.id}` },
    })
  }

  commands.push({
    id: "pref:snap",
    label: preferences.snapMode ? "关闭节点吸附" : "开启节点吸附",
    section: "偏好",
    keywords: ["snap", "align", "xifu"],
    action: { kind: "preference", patch: { snapMode: !preferences.snapMode } },
  })

  const nextAgentMode = preferences.agentExecutionMode === "confirm" ? "auto" : "confirm"
  commands.push({
    id: "pref:agent-mode",
    label:
      nextAgentMode === "auto"
        ? "Agent 改为「直接执行」"
        : "Agent 改为「先确认」",
    section: "偏好",
    keywords: ["agent", "execution", "confirm", "auto"],
    action: { kind: "preference", patch: { agentExecutionMode: nextAgentMode } },
  })

  for (const count of IMAGE_COUNT_OPTIONS) {
    if (count === preferences.imageDefaults.count) continue
    commands.push({
      id: `pref:image-count:${count}`,
      label: `默认生成 ${count} 张`,
      section: "生成默认值",
      keywords: ["count", "images", "zhangshu"],
      hint: `当前 ${preferences.imageDefaults.count} 张`,
      action: {
        kind: "preference",
        patch: { imageDefaults: { ...preferences.imageDefaults, count } },
      },
    })
  }

  for (const resolution of IMAGE_RESOLUTION_OPTIONS) {
    if (resolution === preferences.imageDefaults.resolution) continue
    commands.push({
      id: `pref:image-resolution:${resolution}`,
      label: `默认分辨率 ${resolution}`,
      section: "生成默认值",
      keywords: ["resolution", "size", resolution],
      hint: `当前 ${preferences.imageDefaults.resolution}`,
      action: {
        kind: "preference",
        patch: { imageDefaults: { ...preferences.imageDefaults, resolution } },
      },
    })
  }

  for (const quality of IMAGE_QUALITY_OPTIONS) {
    if (quality === preferences.imageDefaults.quality) continue
    commands.push({
      id: `pref:image-quality:${quality}`,
      label: `默认画质 ${QUALITY_LABELS[quality]}`,
      section: "生成默认值",
      keywords: ["quality", quality],
      hint: `当前 ${QUALITY_LABELS[preferences.imageDefaults.quality]}`,
      action: {
        kind: "preference",
        patch: { imageDefaults: { ...preferences.imageDefaults, quality } },
      },
    })
  }

  return commands
}
