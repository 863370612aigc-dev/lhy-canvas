import { describe, expect, it } from "vitest"

import {
  DEFAULT_IMAGE_GENERATION_SETTINGS,
  IMAGE_ASPECT_RATIO_OPTIONS,
  imageDimensionsForSettings,
  normalizeImageGenerationSettings,
} from "./image-generation-settings"

describe("image generation settings", () => {
  it("provides LibTV-style defaults", () => {
    expect(DEFAULT_IMAGE_GENERATION_SETTINGS).toMatchObject({
      quality: "standard",
      resolution: "1K",
      aspectRatio: "1:1",
      count: 1,
    })
  })

  it("clamps invalid values into a request-safe typed shape", () => {
    const invalid = JSON.parse('{"quality":"ultra","resolution":"bad","aspectRatio":"bad","count":99}') as unknown
    expect(normalizeImageGenerationSettings(invalid)).toEqual(
      DEFAULT_IMAGE_GENERATION_SETTINGS,
    )
  })

  it("offers the complete common ratio set from the reference", () => {
    expect(IMAGE_ASPECT_RATIO_OPTIONS).toEqual([
      "1:1", "1:2", "2:1", "9:16", "16:9", "3:4", "4:3",
      "3:2", "2:3", "5:4", "4:5", "21:9", "9:21",
    ])
  })

  it("maps ratio and resolution to provider-ready pixel dimensions", () => {
    expect(imageDimensionsForSettings({
      ...DEFAULT_IMAGE_GENERATION_SETTINGS,
      resolution: "2K",
      aspectRatio: "16:9",
    })).toEqual({ width: 2048, height: 1152 })
    expect(imageDimensionsForSettings({
      ...DEFAULT_IMAGE_GENERATION_SETTINGS,
      resolution: "2K",
      aspectRatio: "9:16",
    })).toEqual({ width: 1152, height: 2048 })
  })
})
