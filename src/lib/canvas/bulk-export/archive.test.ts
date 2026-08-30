import { unzipSync } from "fflate"
import { describe, expect, it } from "vitest"

import { zipExportEntries } from "./archive"

const encode = (text: string) => new TextEncoder().encode(text)
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe("building the archive", () => {
  it("round-trips every file, byte for byte", async () => {
    const archive = await zipExportEntries([
      { name: "1-甲.png", bytes: encode("first") },
      { name: "2-乙.mp4", bytes: encode("second") },
    ])

    const unpacked = unzipSync(archive)
    expect(Object.keys(unpacked).sort()).toEqual(["1-甲.png", "2-乙.mp4"])
    expect(decode(unpacked["1-甲.png"])).toBe("first")
    expect(decode(unpacked["2-乙.mp4"])).toBe("second")
  })

  it("keeps non-ASCII file names intact", async () => {
    // The names come from Chinese prompts; a zip that mangles them is a zip of
    // files nobody can match back to the canvas.
    const archive = await zipExportEntries([{ name: "1-赛博朋克街道.png", bytes: encode("x") }])
    expect(Object.keys(unzipSync(archive))).toEqual(["1-赛博朋克街道.png"])
  })

  it("produces a valid empty archive rather than failing", async () => {
    expect(unzipSync(await zipExportEntries([]))).toEqual({})
  })

  it("stores rather than compresses, since the input is already compressed", async () => {
    // Deflating a PNG again spends CPU on the main thread to save almost
    // nothing. Stored entries stay at least as large as their input.
    const bytes = encode("A".repeat(4096))
    const archive = await zipExportEntries([{ name: "1-图片.png", bytes }])
    expect(archive.byteLength).toBeGreaterThan(bytes.byteLength)
  })
})
