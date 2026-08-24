import { describe, expect, it } from "vitest"

import { formatOriginalDownloadLabel } from "./original-download-label"

describe("original download label", () => {
  it("names the source resolution so a resized node cannot mislead", () => {
    expect(formatOriginalDownloadLabel("下载原图", { width: 1680, height: 720 })).toBe(
      "下载原图（1680 × 720）"
    )
  })

  it("rounds fractional asset dimensions", () => {
    expect(formatOriginalDownloadLabel("下载原图", { width: 1023.6, height: 575.2 })).toBe(
      "下载原图（1024 × 575）"
    )
  })

  it("falls back to the plain label rather than claiming a size it does not know", () => {
    expect(formatOriginalDownloadLabel("下载原图")).toBe("下载原图")
    expect(formatOriginalDownloadLabel("下载原图", null)).toBe("下载原图")
    expect(formatOriginalDownloadLabel("下载原图", { width: 0, height: 720 })).toBe("下载原图")
    expect(formatOriginalDownloadLabel("下载原图", { width: -1, height: 720 })).toBe("下载原图")
    expect(formatOriginalDownloadLabel("下载原图", { width: Number.NaN, height: 720 })).toBe(
      "下载原图"
    )
  })
})
