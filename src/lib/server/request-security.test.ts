import { describe, expect, it } from "vitest"

import { validateJsonSameOriginWrite } from "./request-security"

describe("validateJsonSameOriginWrite", () => {
  it("accepts same-origin JSON writes", () => {
    const request = new Request("http://localhost/api/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Origin: "http://localhost",
      },
      body: "{}",
    })

    expect(validateJsonSameOriginWrite(request)).toBeNull()
  })

  it("treats localhost and numeric loopback as the same local app", () => {
    const request = new Request("http://localhost:3001/api/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://127.0.0.1:3001",
      },
      body: "{}",
    })

    expect(validateJsonSameOriginWrite(request)).toBeNull()
  })

  it("rejects cross-origin requests", async () => {
    const response = validateJsonSameOriginWrite(
      new Request("http://localhost/api/test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://attacker.example",
        },
        body: "{}",
      })
    )

    expect(response?.status).toBe(403)
    await expect(response?.json()).resolves.toEqual({ error: "不允许跨来源执行此操作" })
  })

  it("rejects matching Host and Origin values for non-loopback targets", () => {
    const response = validateJsonSameOriginWrite(
      new Request("https://attacker.example/api/test", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://attacker.example" },
        body: "{}",
      })
    )
    expect(response?.status).toBe(403)
  })

  it("rejects no-cors compatible text/plain writes", () => {
    const response = validateJsonSameOriginWrite(
      new Request("http://localhost/api/test", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "{}",
      })
    )

    expect(response?.status).toBe(415)
  })
})
