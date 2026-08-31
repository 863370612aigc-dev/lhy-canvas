import type { CanvasDataType } from "@/lib/canvas/data-graph"
import { approximateLinkLength, resolveLinkFlow } from "@/lib/canvas/link-flow"

export type CanvasNodeLink = {
  id: string
  source: { x: number; y: number }
  target: { x: number; y: number }
  dataType?: CanvasDataType
  state?: "fresh" | "stale" | "missing"
  selected?: boolean
  sourceShapeId?: string
  targetShapeId?: string
}

function createLinkPath(link: CanvasNodeLink) {
  const controlOffset = Math.max(80, Math.abs(link.target.x - link.source.x) * 0.45)
  const sourceDirection = link.source.x <= link.target.x ? 1 : -1
  return `M ${link.source.x} ${link.source.y} C ${link.source.x + controlOffset * sourceDirection} ${
    link.source.y
  }, ${link.target.x - controlOffset * sourceDirection} ${link.target.y}, ${link.target.x} ${
    link.target.y
  }`
}

/**
 * The three strokes that make up the travelling light.
 *
 * They share one dash pattern and one animation, so they move as a single
 * band; what differs is width and blur. Stacking a wide soft bloom under a
 * medium body under a thin bright core is what gives the band soft edges and
 * depth — a single stroke with a hard dash edge reads as marching ants.
 */
const FLOW_STROKES = ["bloom", "body", "core"] as const

export function CanvasNodeLinkLayer({ links }: { links: readonly CanvasNodeLink[] }) {
  if (links.length === 0) return null

  return (
    <svg className="video-node-link-layer" aria-hidden="true">
      {links.map((link, index) => {
        const flow = resolveLinkFlow({
          length: approximateLinkLength(link.source, link.target),
          index,
          state: link.state,
          dataType: link.dataType,
          selected: link.selected,
        })
        const linkClassName = [
          link.dataType ? "is-data-link" : "is-version-link",
          link.dataType ? `is-${link.dataType}` : "",
          link.state ? `is-${link.state}` : "",
          link.selected ? "is-selected" : "",
          flow.animated ? "is-flowing" : "",
        ]
          .filter(Boolean)
          .join(" ")
        const path = createLinkPath(link)

        return (
          <g
            key={link.id}
            className={linkClassName}
            data-link-id={link.id}
            data-link-state={link.state}
            style={
              {
                "--link-flow-duration": `${flow.durationSeconds}s`,
                "--link-flow-delay": `${flow.delaySeconds}s`,
                "--link-flow-dash": flow.dashArray,
                "--link-flow-intensity": String(flow.intensity),
              } as React.CSSProperties
            }
          >
            <path className="video-node-link-layer__carrier" d={path} pathLength="100" />
            {FLOW_STROKES.map((layer) => (
              <path
                key={layer}
                className={`video-node-link-layer__flow is-${layer}`}
                d={path}
                pathLength="100"
              />
            ))}
          </g>
        )
      })}
    </svg>
  )
}
