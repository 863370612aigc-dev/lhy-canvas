import type { CanvasDataType } from "@/lib/canvas/data-graph"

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

export function CanvasNodeLinkLayer({ links }: { links: readonly CanvasNodeLink[] }) {
  if (links.length === 0) return null

  return (
    <svg className="video-node-link-layer" aria-hidden="true">
      {links.map((link, index) => {
        const linkClassName = [
          link.dataType ? "is-data-link" : "is-version-link",
          link.dataType ? `is-${link.dataType}` : "",
          link.state ? `is-${link.state}` : "",
          link.selected ? "is-selected" : "",
        ].filter(Boolean).join(" ")
        const path = createLinkPath(link)
        const motionPathId = `canvas-link-path-${index}-${link.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`

        return (
          <g
            key={link.id}
            className={linkClassName}
            data-link-id={link.id}
            data-link-state={link.state}
          >
            <path id={motionPathId} className="video-node-link-layer__carrier" d={path} pathLength="100" />
            <path className="video-node-link-layer__aura" d={path} pathLength="100" />
            <path className="video-node-link-layer__flow" d={path} pathLength="100" />
            <path
              className="video-node-link-layer__comet"
              d="M -18 0 C -12 -1.1 -4 -2.4 0 0 C -4 2.4 -12 1.1 -18 0 Z"
            >
              <animateMotion
                dur="1.9s"
                begin={`${-(index % 7) * 0.14}s`}
                repeatCount="indefinite"
                rotate="auto"
                calcMode="linear"
                keyPoints="0;1"
                keyTimes="0;1"
              >
                <mpath href={`#${motionPathId}`} />
              </animateMotion>
            </path>
          </g>
        )
      })}
    </svg>
  )
}
