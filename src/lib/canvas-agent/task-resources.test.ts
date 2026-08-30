import { describe, expect, it, vi } from "vitest"

import { createTaskResourceCache } from "./task-resources"

describe("sharing one request's disk reads", () => {
  it("reads once however many states ask", async () => {
    // `understanding`, `reading-skill` and `compiling-prompt` all want the same
    // skill document within one request.
    const cache = createTaskResourceCache<string, string>()
    const load = vi.fn(async () => "document")

    const results = [
      await cache.skill("task:skill", load),
      await cache.skill("task:skill", load),
      await cache.skill("task:skill", load),
    ]

    expect(load).toHaveBeenCalledTimes(1)
    expect(results).toEqual(["document", "document", "document"])
  })

  it("keeps the context and the skill apart", async () => {
    // The same key in both stores must not collide: a task's id appears in
    // both, so one shared map would hand the skill back as the context.
    const cache = createTaskResourceCache<string, string>()
    await expect(cache.context("k", async () => "context")).resolves.toBe("context")
    await expect(cache.skill("k", async () => "skill")).resolves.toBe("skill")
  })

  it("reads again for a different identifier", async () => {
    // A task pointed at another snapshot must not be handed the previous one.
    const cache = createTaskResourceCache<string, string>()
    const load = vi.fn(async (id: string) => id)

    await cache.context("task:snapshot-a", () => load("a"))
    await cache.context("task:snapshot-b", () => load("b"))

    expect(load).toHaveBeenCalledTimes(2)
  })

  it("collapses two reads that start before either finishes", async () => {
    // Storing the promise rather than the value is what removes the exact case
    // the memo exists for.
    const cache = createTaskResourceCache<string, string>()
    let started = 0
    const load = async () => {
      started += 1
      await new Promise((resolve) => setTimeout(resolve, 5))
      return "document"
    }

    const [first, second] = await Promise.all([
      cache.skill("k", load),
      cache.skill("k", load),
    ])

    expect(started).toBe(1)
    expect(first).toBe(second)
  })
})

describe("when a read fails", () => {
  it("does not remember the failure", async () => {
    // Otherwise the next state inherits an error whose cause — a file mid-write,
    // a permission since fixed — may already be gone.
    const cache = createTaskResourceCache<string, string>()
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("EBUSY"))
      .mockResolvedValueOnce("document")

    await expect(cache.skill("k", load)).rejects.toThrow("EBUSY")
    await expect(cache.skill("k", load)).resolves.toBe("document")
    expect(load).toHaveBeenCalledTimes(2)
  })

  it("passes the original error through, unchanged", async () => {
    const cache = createTaskResourceCache<string, string>()
    const failure = new Error("画布上下文不存在：ctx-1")
    await expect(cache.context("k", () => Promise.reject(failure))).rejects.toBe(failure)
  })
})

describe("scope", () => {
  it("shares nothing between two caches", async () => {
    // A skill file edited between two runs has to be picked up by the next
    // run; a module-level cache would serve the old text until restart.
    const load = vi.fn(async () => "document")
    await createTaskResourceCache<string, string>().skill("k", load)
    await createTaskResourceCache<string, string>().skill("k", load)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it("caches an undefined result too, since 'no skill' is also an answer", async () => {
    const cache = createTaskResourceCache<undefined, undefined>()
    const load = vi.fn(async () => undefined)
    await cache.skill("k", load)
    await cache.skill("k", load)
    expect(load).toHaveBeenCalledTimes(1)
  })
})
