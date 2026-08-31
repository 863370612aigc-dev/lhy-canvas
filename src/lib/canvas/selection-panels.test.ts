import { describe, expect, it } from "vitest"

import {
  resolveSelectionPanels,
  type CanvasSelectionKind,
} from "./selection-panels"

const everyKind: CanvasSelectionKind[] = ["holder", "image", "video", "text", "other", null]

describe("selection panels", () => {
  it("shows the size bar exactly where it renders: a holder or a video", () => {
    expect(resolveSelectionPanels("holder").sizeBar).toBe(true)
    expect(resolveSelectionPanels("video").sizeBar).toBe(true)
    expect(resolveSelectionPanels("image").sizeBar).toBe(false)
    expect(resolveSelectionPanels("text").sizeBar).toBe(false)
    expect(resolveSelectionPanels("other").sizeBar).toBe(false)
    expect(resolveSelectionPanels(null).sizeBar).toBe(false)
  })

  it("shows the generation panel exactly where it renders", () => {
    expect(resolveSelectionPanels("holder").generationPanel).toBe(true)
    expect(resolveSelectionPanels("video").generationPanel).toBe(true)
    expect(resolveSelectionPanels("text").generationPanel).toBe(true)
    expect(resolveSelectionPanels("image").generationPanel).toBe(false)
    expect(resolveSelectionPanels("other").generationPanel).toBe(false)
    expect(resolveSelectionPanels(null).generationPanel).toBe(false)
  })

  it("never lets one node kind keep the other's reference images", () => {
    // The holder panel reads image references, the video panel video ones;
    // a selection may never hold on to the list it cannot show.
    const holder = resolveSelectionPanels("holder")
    expect(holder.imageReferences).toBe(true)
    expect(holder.videoReferences).toBe(false)

    const video = resolveSelectionPanels("video")
    expect(video.videoReferences).toBe(true)
    expect(video.imageReferences).toBe(false)
  })

  it("keeps no reference images for kinds with no reference panel", () => {
    for (const kind of ["image", "text", "other", null] as CanvasSelectionKind[]) {
      const panels = resolveSelectionPanels(kind)
      expect(panels.imageReferences).toBe(false)
      expect(panels.videoReferences).toBe(false)
    }
  })

  it("drops the connector menu only when the selection is not a node", () => {
    for (const kind of ["holder", "image", "video", "text"] as CanvasSelectionKind[]) {
      expect(resolveSelectionPanels(kind).connectorMenu).toBe(true)
    }
    expect(resolveSelectionPanels("other").connectorMenu).toBe(false)
    expect(resolveSelectionPanels(null).connectorMenu).toBe(false)
  })

  it("shows nothing at all when nothing is selected", () => {
    expect(resolveSelectionPanels(null)).toEqual({
      imageReferences: false,
      videoReferences: false,
      sizeBar: false,
      generationPanel: false,
      connectorMenu: false,
    })
  })

  it("never shows a reference list without the panel that renders it", () => {
    // Reference images only ever reach the user through the generation panel.
    for (const kind of everyKind) {
      const panels = resolveSelectionPanels(kind)
      if (panels.imageReferences || panels.videoReferences) {
        expect(panels.generationPanel).toBe(true)
      }
    }
  })

  it("answers for every selection kind, including unknown ones", () => {
    for (const kind of everyKind) {
      expect(Object.values(resolveSelectionPanels(kind)).every((flag) => typeof flag === "boolean"))
        .toBe(true)
    }
  })
})
