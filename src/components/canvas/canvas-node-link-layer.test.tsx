/** @vitest-environment jsdom */

import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { CanvasNodeLinkLayer } from "./canvas-node-link-layer"

afterEach(cleanup)

describe("CanvasNodeLinkLayer", () => {
  it("renders one tapered comet without terminal circles or round dash dots", () => {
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
    expect(group?.querySelectorAll("path")).toHaveLength(4)
    expect(group?.querySelectorAll("circle")).toHaveLength(0)
    expect(group?.querySelector(".video-node-link-layer__aura")?.getAttribute("pathLength")).toBe("100")
    expect(group?.querySelector(".video-node-link-layer__comet animateMotion")).toBeTruthy()
    expect(group?.querySelector(".video-node-link-layer__comet mpath")?.getAttribute("href")).toContain("#canvas-link-path-")
    expect(group?.querySelector(".video-node-link-layer__highlight")).toBeNull()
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
