/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { ImageGenerationSettings } from "./image-generation-settings"

describe("ImageGenerationSettings", () => {
  it("opens LibTV-style segmented quality, resolution, ratio and count controls", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<ImageGenerationSettings value={{ quality: "standard", resolution: "1K", aspectRatio: "1:1", count: 1 }} onChange={onChange} />)

    await user.click(screen.getByRole("button", { name: "图片生成参数" }))
    expect(screen.getByRole("dialog", { name: "图片生成参数" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "低画质" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "标准画质" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "高画质" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "2K" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "比例 21:9" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "生成 4 张" })).toBeTruthy()

    await user.click(screen.getByRole("button", { name: "比例 16:9" }))
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ aspectRatio: "16:9" }))
  })
})
