import { describe, expect, it } from "vitest"

import {
  CanvasBackupRouteError,
  errorResponse,
  readRequestBytes,
  safeContentDisposition,
} from "./_shared"

describe("canvas backup API request boundary", () => {
  it("enforces declared and actually streamed byte limits", async () => {
    await expect(
      readRequestBytes(
        new Request("http://localhost/api/canvas-backups", {
          method: "POST",
          headers: { "content-length": "5" },
          body: "x",
        }),
        4
      )
    ).rejects.toMatchObject({ code: "request-too-large", status: 413 })

    await expect(
      readRequestBytes(
        new Request("http://localhost/api/canvas-backups", {
          method: "POST",
          body: "12345",
        }),
        4
      )
    ).rejects.toMatchObject({ code: "request-too-large", status: 413 })

    await expect(
      readRequestBytes(
        new Request("http://localhost/api/canvas-backups", {
          method: "POST",
          headers: { "content-length": "not-a-number" },
          body: "x",
        }),
        4
      )
    ).rejects.toMatchObject({ code: "invalid-content-length", status: 400 })
  })

  it("builds an attachment header without path or header injection", () => {
    const disposition = safeContentDisposition("../evil\r\nX-Injected: yes.zip")

    expect(disposition).toMatch(/^attachment; filename="[^"]+"; filename\*=UTF-8''/)
    expect(disposition).not.toMatch(/[\r\n\\/]/)
    expect(disposition).not.toContain("X-Injected")
  })

  it("returns only allowlisted generic error content", async () => {
    const secret = "C:\\Users\\operator\\private\\workspace.json API_SECRET_CANARY"
    const response = errorResponse(new Error(secret))
    const body = await response.text()

    expect(response.status).toBe(500)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(body).toContain("internal-error")
    expect(body).not.toContain(secret)
    expect(body).not.toContain("workspace.json")

    const typed = errorResponse(
      new CanvasBackupRouteError("request-too-large", "do not expose me", 413)
    )
    expect(typed.status).toBe(413)
    expect(await typed.json()).toEqual({
      error: { code: "request-too-large", message: "Request is too large" },
    })
  })
})

