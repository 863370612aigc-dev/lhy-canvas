"use client"

import { ArrowDownToLine, Clapperboard, Plus, Rows3, Trash2 } from "lucide-react"
import { useId } from "react"

import type { StoryboardShot } from "@/lib/canvas/storyboard"

import { CanvasNodeHeader, CanvasNodeShell } from "./canvas-node-shell"
import { CanvasNodeResizeHandle, type CanvasNodeResizeDelta } from "./canvas-node-resize-handle"

type ScriptNodeCardProps = {
  sourceText: string
  shots: readonly StoryboardShot[]
  onSourceTextChange: (value: string) => void
  onSplit: () => void
  onAddShot: () => void
  onUpdateShot: (shotId: string, patch: Partial<Omit<StoryboardShot, "id">>) => void
  onRemoveShot: (shotId: string) => void
  onExpand: () => void
  /** Closes the chain: turns generated storyboard images into video nodes. */
  onExpandVideos?: () => void
  /** True when a connected upstream text node has resolvable content. */
  hasUpstreamText?: boolean
  /** Explicit pull; replaces the script source with the upstream story. */
  onPullUpstream?: () => void
  onResize?: (delta: CanvasNodeResizeDelta) => void
}

export function ScriptNodeCard({
  sourceText,
  shots,
  onSourceTextChange,
  onSplit,
  onAddShot,
  onUpdateShot,
  onRemoveShot,
  onExpand,
  onExpandVideos,
  hasUpstreamText = false,
  onPullUpstream,
  onResize,
}: ScriptNodeCardProps) {
  const sourceId = `script-node-source-${useId()}`
  const totalDuration = shots.reduce((total, shot) => total + shot.durationSeconds, 0)
  const expandableShotCount = shots.filter((shot) => shot.visual.trim()).length

  return (
    <CanvasNodeShell
      kind="script"
      className="script-node-card"
      ariaLabel="结构化脚本节点"
      header={
        <CanvasNodeHeader
          icon={<Clapperboard size={17} />}
          title="结构化脚本"
          subtitle={shots.length > 0 ? `${shots.length} 镜 · ${totalDuration} 秒` : "故事 → 分镜 → 图片"}
        />
      }
      body={
        <div className="script-node-card__body">
          <div className="script-node-card__source">
            <label htmlFor={sourceId}>故事脚本</label>
            <textarea
              id={sourceId}
              data-canvas-node-interactive
              aria-label="故事脚本"
              value={sourceText}
              placeholder="粘贴故事、广告脚本或一段情节。每行可写：画面 | 台词 | 5秒"
              onChange={(event) => onSourceTextChange(event.currentTarget.value)}
            />
            <div className="script-node-card__source-actions">
              <button
                data-canvas-node-interactive
                type="button"
                disabled={!hasUpstreamText}
                onClick={onPullUpstream}
                title="用上游文本节点的内容替换故事脚本"
              >
                <ArrowDownToLine size={14} />
                从上游取用
              </button>
              <button data-canvas-node-interactive type="button" disabled={!sourceText.trim()} onClick={onSplit}>
                <Rows3 size={14} />
                {shots.length > 0 ? "重新拆分" : "拆成分镜"}
              </button>
              <button data-canvas-node-interactive type="button" onClick={onAddShot}>
                <Plus size={14} />
                新增镜头
              </button>
            </div>
          </div>

          <div className="script-node-card__shots" data-canvas-node-interactive aria-label="分镜列表">
            {shots.length === 0 ? (
              <div className="script-node-card__empty">
                <span aria-hidden="true">01 — 24</span>
                <strong>先写故事，再拆成可执行镜头</strong>
                <p>你可以继续改画面、台词和时长，然后一次展开为图片节点。</p>
              </div>
            ) : (
              shots.map((shot, index) => (
                <article className="script-shot-row" key={shot.id}>
                  <div className="script-shot-row__index">{String(index + 1).padStart(2, "0")}</div>
                  <div className="script-shot-row__fields">
                    <input
                      data-canvas-node-interactive
                      aria-label={`镜头 ${index + 1} 标题`}
                      value={shot.title}
                      placeholder={`镜头 ${index + 1}`}
                      onChange={(event) => onUpdateShot(shot.id, { title: event.currentTarget.value })}
                    />
                    <textarea
                      data-canvas-node-interactive
                      aria-label={`镜头 ${index + 1} 画面`}
                      value={shot.visual}
                      placeholder="画面、景别、动作"
                      onChange={(event) => onUpdateShot(shot.id, { visual: event.currentTarget.value })}
                    />
                    <input
                      data-canvas-node-interactive
                      aria-label={`镜头 ${index + 1} 台词`}
                      value={shot.dialogue}
                      placeholder="台词（可留空）"
                      onChange={(event) => onUpdateShot(shot.id, { dialogue: event.currentTarget.value })}
                    />
                  </div>
                  <div className="script-shot-row__utility">
                    <label>
                      <input
                        data-canvas-node-interactive
                        aria-label={`镜头 ${index + 1} 时长`}
                        type="number"
                        min={1}
                        max={60}
                        value={shot.durationSeconds}
                        onChange={(event) => onUpdateShot(shot.id, {
                          durationSeconds: Math.max(1, Math.min(60, Number(event.currentTarget.value) || 1)),
                        })}
                      />
                      <span>秒</span>
                    </label>
                    <button
                      data-canvas-node-interactive
                      type="button"
                      aria-label={`删除镜头 ${index + 1}`}
                      title={`删除镜头 ${index + 1}`}
                      onClick={() => onRemoveShot(shot.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
          {onResize ? <CanvasNodeResizeHandle ariaLabel="调整脚本节点大小" onResize={onResize} /> : null}
        </div>
      }
      footer={
        <div className="script-node-card__footer">
          <span>每个镜头会保留脚本引用</span>
          <button data-canvas-node-interactive type="button" disabled={expandableShotCount === 0} onClick={onExpand}>
            展开到画布
          </button>
          <button
            data-canvas-node-interactive
            type="button"
            disabled={expandableShotCount === 0}
            onClick={onExpandVideos}
          >
            生成分镜视频
          </button>
        </div>
      }
    />
  )
}
