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
})
