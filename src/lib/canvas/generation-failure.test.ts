import { describe, expect, it } from "vitest"

import {
  GenerationRequestError,
  classifyGenerationFailure,
  classifyThrownGenerationFailure,
} from "./generation-failure"

describe("generation failure classification", () => {
  it("names an auth failure and does not offer a retry", () => {
    // Retrying the same rejected key just burns another round trip.
    const failure = classifyGenerationFailure({ status: 401 })
    expect(failure.kind).toBe("auth")
    expect(failure.retryable).toBe(false)
    expect(failure.nextStep).toContain("API Key")
  })

  it("treats 403 as an auth failure too", () => {
    expect(classifyGenerationFailure({ status: 403 }).kind).toBe("auth")
  })

  it("points a 404 at the model name rather than the network", () => {
    const failure = classifyGenerationFailure({ status: 404 })
    expect(failure.kind).toBe("not-found")
    expect(failure.retryable).toBe(false)
    expect(failure.nextStep).toContain("模型")
  })

  it("marks rate limiting as worth retrying later", () => {
    const failure = classifyGenerationFailure({ status: 429 })
    expect(failure.kind).toBe("rate-limit")
    expect(failure.retryable).toBe(true)
  })

  it("marks upstream server errors as worth retrying", () => {
    for (const status of [500, 502, 503, 504]) {
      const failure = classifyGenerationFailure({ status })
      expect(failure.kind).toBe("upstream")
      expect(failure.retryable).toBe(true)
    }
  })

  it("does not offer a retry for a rejected request", () => {
    for (const status of [400, 422]) {
      const failure = classifyGenerationFailure({ status })
      expect(failure.kind).toBe("invalid-request")
      expect(failure.retryable).toBe(false)
    }
  })

  it("keeps the provider's own message so detail is not lost", () => {
    const failure = classifyGenerationFailure({
      status: 400,
      message: "prompt contains unsupported characters",
    })
    expect(failure.message).toContain("prompt contains unsupported characters")
  })

  it("falls back to the message when no status survived", () => {
    // Fetch rejections and aborts arrive with no response at all.
    expect(classifyGenerationFailure({ message: "连接中断或超时" }).kind).toBe("timeout")
    expect(classifyGenerationFailure({ message: "The operation was aborted" }).kind).toBe("timeout")
    expect(classifyGenerationFailure({ message: "fetch failed" }).kind).toBe("network")
  })

  it("reads an auth hint out of a message when the status is absent", () => {
    expect(classifyGenerationFailure({ message: "401 Unauthorized" }).kind).toBe("auth")
    expect(classifyGenerationFailure({ message: "invalid api key" }).kind).toBe("auth")
  })

  it("prefers the status over a misleading message", () => {
    // A 429 body often mentions quota, which reads like a billing problem.
    const failure = classifyGenerationFailure({
      status: 429,
      message: "You exceeded your current quota",
    })
    expect(failure.kind).toBe("rate-limit")
  })

  it("gives an unknown failure a usable message rather than an empty one", () => {
    const failure = classifyGenerationFailure({})
    expect(failure.kind).toBe("unknown")
    expect(failure.message.trim()).not.toBe("")
    expect(failure.nextStep.trim()).not.toBe("")
  })

  it("classifies a thrown request error by the status it carried", () => {
    // The status used to be dropped at the throw, which is why a rejected key
    // and a provider outage looked identical downstream.
    const failure = classifyThrownGenerationFailure(
      new GenerationRequestError("模型返回了错误", 401)
    )
    expect(failure.kind).toBe("auth")
  })

  it("still classifies a plain Error by its message", () => {
    expect(classifyThrownGenerationFailure(new Error("fetch failed")).kind).toBe("network")
  })

  it("does not fall over on a non-Error throw", () => {
    expect(classifyThrownGenerationFailure("boom").kind).toBe("unknown")
  })

  it("always supplies both what happened and what to do next", () => {
    const statuses = [400, 401, 403, 404, 408, 422, 429, 500, 502, 503, 504]
    for (const status of statuses) {
      const failure = classifyGenerationFailure({ status })
      expect(failure.message.trim()).not.toBe("")
      expect(failure.nextStep.trim()).not.toBe("")
    }
  })
})
