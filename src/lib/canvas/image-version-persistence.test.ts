import { afterEach, describe, expect, it, vi } from "vitest"

import { persistImageVersion } from "./image-version-persistence"
import { generatePoster } from "./poster-generator"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("poster fallback persistence", () => {
  it("keeps the real generated SVG data URL live without POSTing it", async () => {
    const poster = await generatePoster({ prompt: "offline poster fallback" })
    const fetchSpy = vi.fn(async () => Response.json({ version: poster }))
    vi.stubGlobal("fetch", fetchSpy)

    const persisted = await persistImageVersion(poster)

    expect(persisted).toEqual(poster)
    expect(persisted.src).toMatch(/^data:image\/svg\+xml/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
