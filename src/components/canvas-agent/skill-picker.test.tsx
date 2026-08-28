/** @vitest-environment jsdom */

import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearApiConfig, DEFAULT_API_CONFIG, saveApiConfigToSession } from "@/lib/canvas/api-config"
import { saveModelCatalogToSession } from "@/lib/canvas/model-catalog"
import { SkillPicker } from "./skill-picker"

beforeEach(() => {
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ skills: [], discovered: [] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  })) as typeof fetch
  saveApiConfigToSession({
    ...DEFAULT_API_CONFIG,
    textConnectionId: "text-connection",
    textBaseUrl: "https://provider.example/v1",
    textModel: "model-default",
    textConfigured: true,
  })
  saveModelCatalogToSession([
    { id: "model-default", connectionId: "text-connection", baseUrl: "https://provider.example/v1", modalities: ["text"], guessedModalities: ["text"], confidence: "high", confirmed: true, health: { status: "available", checkedAt: "2026-08-28T08:00:00.000Z" } },
    { id: "model-second", connectionId: "text-connection", baseUrl: "https://provider.example/v1", modalities: ["text"], guessedModalities: ["text"], confidence: "high", confirmed: true, health: { status: "available", checkedAt: "2026-08-28T08:01:00.000Z" } },
    { id: "model-broken", connectionId: "text-connection", baseUrl: "https://provider.example/v1", modalities: ["text"], guessedModalities: ["text"], confidence: "high", confirmed: true, health: { status: "unavailable", checkedAt: "2026-08-28T08:02:00.000Z", errorCode: "HTTP_404" } },
  ])
})

afterEach(() => {
  cleanup()
  clearApiConfig()
  window.sessionStorage.clear()
  vi.restoreAllMocks()
})

describe("SkillPicker model catalog", () => {
  it("lists only inference-available text models from the active Agent connection", async () => {
    const user = userEvent.setup()
    const onModelChange = vi.fn()
    render(<SkillPicker value="" onSkillChange={vi.fn()} modelValue="" onModelChange={onModelChange} compact />)

    await user.click(screen.getByRole("button", { name: /选择模型与 Skill/ }))
    await waitFor(() => expect(screen.getByRole("button", { name: "model-second" })).toBeTruthy())
    expect(screen.queryByRole("button", { name: "model-broken" })).toBeNull()
    await user.click(screen.getByRole("button", { name: "model-second" }))

    expect(onModelChange).toHaveBeenCalledWith("model-second")
  })
})
