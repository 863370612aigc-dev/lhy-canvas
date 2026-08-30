/** @vitest-environment jsdom */

import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { CanvasNodeLinkLayer } from "./canvas-node-link-layer"

afterEach(cleanup)

describe("CanvasNodeLinkLayer", () => {
  it("draws the light as a band filling the link, not a particle on it", () => {
    const { container } = render(
      <CanvasNodeLinkLayer
        links={[{
          id: "edge-1",
          source: { x: 20, y: 40 },
          target: { x: 320, y: 180 },
          dataType: "text",
          state: "fresh",
        }]}
      />
    )

    const group = container.querySelector('[data-link-id="edge-1"]')
    expect(group?.classList.contains("is-text")).toBe(true)
    expect(group?.classList.contains("is-fresh")).toBe(true)
    expect(group?.classList.contains("is-flowing")).toBe(true)

    // One carrier plus the three strokes that make up the band.
    expect(group?.querySelectorAll("path")).toHaveLength(4)
    expect(group?.querySelectorAll("circle")).toHaveLength(0)

    // The particle is gone: no motion path, no travelling shape.
    expect(group?.querySelector("animateMotion")).toBeNull()
    expect(group?.querySelector("mpath")).toBeNull()

    for (const layer of ["is-bloom", "is-body", "is-core"]) {
      const stroke = group?.querySelector(`.video-node-link-layer__flow.${layer}`)
      expect(stroke?.getAttribute("pathLength")).toBe("100")
    }
  })

  it("hands the flow timing to CSS as custom properties", () => {
    const { container } = render(
      <CanvasNodeLinkLayer
        links={[{
          id: "edge-1",
          source: { x: 0, y: 0 },
          target: { x: 600, y: 0 },
          dataType: "image",
          state: "fresh",
        }]}
      />
    )

    const style = container.querySelector('[data-link-id="edge-1"]')?.getAttribute("style") ?? ""
    expect(style).toContain("--link-flow-duration")
    expect(style).toContain("--link-flow-dash")
    expect(style).toContain("--link-flow-intensity")
  })

  it("does not run the light on a link that is not carrying anything", () => {
    // The animation says data is moving through here; a stale edge is not.
    const { container } = render(
      <CanvasNodeLinkLayer
        links={[{
          id: "edge-stale",
          source: { x: 0, y: 0 },
          target: { x: 200, y: 0 },
          dataType: "image",
          state: "stale",
        }]}
      />
    )

    const group = container.querySelector('[data-link-id="edge-stale"]')
    expect(group?.classList.contains("is-flowing")).toBe(false)
    expect(group?.classList.contains("is-stale")).toBe(true)
  })

  it("gives a longer link a longer sweep, so the light keeps one speed", () => {
    const { container } = render(
      <CanvasNodeLinkLayer
        links={[
          { id: "short", source: { x: 0, y: 0 }, target: { x: 400, y: 0 }, dataType: "text", state: "fresh" },
          { id: "long", source: { x: 0, y: 0 }, target: { x: 900, y: 0 }, dataType: "text", state: "fresh" },
        ]}
      />
    )

    const duration = (id: string) =>
      Number(
        /--link-flow-duration:\s*([\d.]+)s/.exec(
          container.querySelector(`[data-link-id="${id}"]`)?.getAttribute("style") ?? ""
        )?.[1]
      )

    expect(duration("long")).toBeGreaterThan(duration("short"))
  })

  it.each([
    ["text", "is-text"],
    ["image", "is-image"],
    ["video", "is-video"],
    ["audio", "is-audio"],
    ["storyboard", "is-storyboard"],
    ["material", "is-material"],
  ] as const)("exposes the %s data color and selected state", (dataType, dataClassName) => {
    const { container } = render(
      <CanvasNodeLinkLayer
        links={[{
          id: `edge-${dataType}`,
          source: { x: 20, y: 40 },
          target: { x: 320, y: 180 },
          dataType,
          state: "fresh",
          selected: true,
        }]}
      />
    )

    const group = container.querySelector(`[data-link-id="edge-${dataType}"]`)
    expect(group?.classList.contains(dataClassName)).toBe(true)
    expect(group?.classList.contains("is-selected")).toBe(true)
    expect(group?.getAttribute("data-link-state")).toBe("fresh")
  })

  it.each(["fresh", "stale", "missing"] as const)(
    "renders the %s transfer state without endpoint dots",
    (state) => {
      const { container } = render(
        <CanvasNodeLinkLayer
          links={[{
            id: `edge-${state}`,
            source: { x: 20, y: 40 },
            target: { x: 320, y: 180 },
            dataType: "image",
            state,
          }]}
        />
      )

      const group = container.querySelector(`[data-link-id="edge-${state}"]`)
      expect(group?.classList.contains(`is-${state}`)).toBe(true)
      expect(group?.getAttribute("data-link-state")).toBe(state)
      expect(group?.querySelectorAll("circle")).toHaveLength(0)
    }
  )
})
