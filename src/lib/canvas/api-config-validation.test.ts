import { describe, expect, it } from "vitest"

import { validateApiConfigDraft, type ApiConfigDraft } from "./api-config-validation"

function draft(overrides: Partial<ApiConfigDraft> = {}): ApiConfigDraft {
  return {
    slot: "image",
    protocol: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "gpt-image-1",
    apiKey: "sk-live-abc123",
    ...overrides,
  }
}

function messagesFor(result: ReturnType<typeof validateApiConfigDraft>, field: string) {
  return result.issues.filter((issue) => issue.field === field).map((issue) => issue.message)
}

describe("api config validation", () => {
  it("accepts a complete configuration", () => {
    const result = validateApiConfigDraft(draft())
    expect(result.issues).toEqual([])
    expect(result.canSave).toBe(true)
  })

  it("refuses an empty Base URL instead of saving a config that cannot run", () => {
    // The previous check short-circuited on empty, so a blank Base URL saved
    // cleanly and only failed once the user paid for a generation.
    const result = validateApiConfigDraft(draft({ baseUrl: "   " }))
    expect(result.canSave).toBe(false)
    expect(messagesFor(result, "baseUrl")).toHaveLength(1)
  })

  it("refuses a Base URL that is not http or https", () => {
    expect(validateApiConfigDraft(draft({ baseUrl: "ftp://example.com" })).canSave).toBe(false)
    expect(validateApiConfigDraft(draft({ baseUrl: "openrouter.ai/api/v1" })).canSave).toBe(false)
  })

  it("refuses an API key pasted into the Base URL field", () => {
    const result = validateApiConfigDraft(draft({ baseUrl: "sk-live-abc123" }))
    expect(result.canSave).toBe(false)
    expect(messagesFor(result, "baseUrl")[0]).toContain("API Key")
  })

  it("refuses credentials embedded in the Base URL", () => {
    // Credentials in the URL leak into logs and referrers.
    const result = validateApiConfigDraft(
      draft({ baseUrl: "https://user:secret@openrouter.ai/api/v1" })
    )
    expect(result.canSave).toBe(false)
  })

  it("warns when the Base URL is a full endpoint rather than the base", () => {
    const result = validateApiConfigDraft(
      draft({ baseUrl: "https://openrouter.ai/api/v1/chat/completions" })
    )
    expect(result.issues.some((issue) => issue.level === "warning")).toBe(true)
    // A warning explains a likely mistake without blocking a valid setup.
    expect(result.canSave).toBe(true)
  })

  it("refuses an empty model name", () => {
    const result = validateApiConfigDraft(draft({ model: "" }))
    expect(result.canSave).toBe(false)
    expect(messagesFor(result, "model")).toHaveLength(1)
  })

  it("warns about an empty API key without blocking the save", () => {
    // A blank key is legitimate when the secret comes from an environment
    // variable, when the server already holds one from an earlier save (the
    // field never echoes it back), or when the endpoint needs no auth.
    // Blocking would break all three, so editing just the model must still save.
    const result = validateApiConfigDraft(draft({ apiKey: "  " }))
    expect(result.canSave).toBe(true)
    expect(result.issues).toContainEqual(
      expect.objectContaining({ field: "apiKey", level: "warning" })
    )
  })

  it("stays silent about the key for a slot managed by server environment variables", () => {
    const result = validateApiConfigDraft(draft({ apiKey: "", serverManaged: true }))
    expect(messagesFor(result, "apiKey")).toEqual([])
    expect(result.canSave).toBe(true)
  })

  it("refuses the Anthropic protocol for image and video slots", () => {
    // Anthropic's API generates text only; picking it here guarantees a
    // failure at generation time.
    for (const slot of ["image", "video"] as const) {
      const result = validateApiConfigDraft(
        draft({ slot, protocol: "anthropic", baseUrl: "https://api.anthropic.com" })
      )
      expect(result.canSave).toBe(false)
      expect(messagesFor(result, "protocol")).toHaveLength(1)
    }
  })

  it("accepts the Anthropic protocol for the text slot", () => {
    const result = validateApiConfigDraft(
      draft({
        slot: "text",
        protocol: "anthropic",
        baseUrl: "https://api.anthropic.com",
        model: "claude-sonnet-4-6",
      })
    )
    expect(result.canSave).toBe(true)
  })

  it("requires project and location only for project-scoped Vertex", () => {
    const missing = validateApiConfigDraft(draft({
      protocol: "vertex-project",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gemini-2.5-flash-image",
      projectId: "",
      location: "",
    }))
    expect(missing.canSave).toBe(false)
    expect(messagesFor(missing, "projectId")).toHaveLength(1)
    expect(messagesFor(missing, "location")).toHaveLength(1)

    expect(validateApiConfigDraft(draft({
      protocol: "vertex-project",
      baseUrl: "https://aiplatform.googleapis.com",
      model: "gemini-2.5-flash-image",
      projectId: "neat-gasket-504407-s6",
      location: "global",
    })).canSave).toBe(true)
  })

  it("collects every problem in one pass", () => {
    // Reporting one at a time turns setup into a guessing game.
    const result = validateApiConfigDraft(
      draft({ baseUrl: "", model: "", apiKey: "" })
    )
    expect(result.issues.filter((issue) => issue.level === "error")).toHaveLength(2)
    expect(result.issues.filter((issue) => issue.level === "warning")).toHaveLength(1)
    expect(result.canSave).toBe(false)
  })
})
