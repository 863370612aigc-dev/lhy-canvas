/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { DarkSelect } from "./dark-select"

describe("DarkSelect", () => {
  it("renders a themed listbox and returns the selected value", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<DarkSelect ariaLabel="服务商" value="vertex" options={[{ value: "vertex", label: "Google Vertex" }, { value: "anthropic", label: "Anthropic Claude" }]} onChange={onChange} />)

    await user.click(screen.getByRole("combobox", { name: "服务商" }))
    expect(screen.getByRole("listbox", { name: "服务商" }).className).toContain("dark-select")
    await user.click(screen.getByRole("option", { name: "Anthropic Claude" }))
    expect(onChange).toHaveBeenCalledWith("anthropic")
  })

  it("supports roving keyboard selection and returns focus to the trigger", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <DarkSelect
        ariaLabel="节点模型"
        value="gemini-3.1-flash-image"
        options={[
          { value: "gemini-3.1-flash-image", label: "Gemini 3.1 Flash Image", description: "图片生成 · 图片编辑" },
          { value: "gemini-3-pro-image", label: "Gemini 3 Pro Image", description: "高质量图片生成 · 图片编辑" },
          { value: "seedream-5-pro", label: "Seedream 5 Pro", description: "图片生成" },
        ]}
        onChange={onChange}
      />
    )

    const trigger = screen.getByRole("combobox", { name: "节点模型" })
    trigger.focus()
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}")

    expect(onChange).toHaveBeenCalledWith("gemini-3-pro-image")
    expect(document.activeElement).toBe(trigger)

    await user.click(trigger)
    await user.keyboard("{End}{Escape}")
    expect(screen.queryByRole("listbox", { name: "节点模型" })).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it("exposes the complete model value while keeping the option content compact", async () => {
    const user = userEvent.setup()
    const modelId = "provider/very-long-model-name-with-version-and-capability"
    render(
      <DarkSelect
        ariaLabel="节点模型"
        value={modelId}
        options={[{
          value: modelId,
          label: modelId,
          description: "文本 · 推理",
        }]}
        onChange={() => undefined}
      />,
    )

    await user.click(screen.getAllByRole("combobox", { name: "节点模型" }).at(-1)!)
    const option = screen.getByRole("option", { name: modelId })
    expect(option.getAttribute("title")).toBe(modelId)
    expect(option.querySelector("strong")?.textContent).toBe(modelId)
    expect(option.querySelector("small")?.textContent).toBe("文本 · 推理")
  })
})
