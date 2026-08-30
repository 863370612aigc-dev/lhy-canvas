import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearProviderConfig, setProviderConfig } from "@/lib/server/provider-config"
import { readUsageRecords } from "@/lib/server/usage-ledger"

import { POST as generateImage } from "./images/generate/route"
import { POST as generateText } from "./text/generate/route"
import { POST as generateVideo } from "./videos/generate/route"

const roots: string[] = []
const previousRoot = process.env.LHY_CANVAS_DATA_DIR

beforeEach(async () => {
  const dataRoot = await mkdtemp(join(tmpdir(), "lhy-usage-wiring-"))
  roots.push(dataRoot)
  process.env.LHY_CANVAS_DATA_DIR = dataRoot
})

afterEach(async () => {
  clearProviderConfig()
  vi.restoreAllMocks()
  process.env.LHY_CANVAS_DATA_DIR = previousRoot
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

const ledger = () => readUsageRecords()

const post = (path: string, body: unknown) =>
  new Request(`http://localhost/api/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })

describe("the image route's ledger lines", () => {
  it("records a generated image against the model that made it", async () => {
    setProviderConfig("image", {
      protocol: "openai-compatible",
      baseUrl: "https://api.example.com/v1",
      model: "gpt-image-1",
      secret: "secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({ data: [{ b64_json: Buffer.from("png").toString("base64") }] })
    )

    const response = await generateImage(post("images/generate", { prompt: "一只猫" }))

    expect(response.status).toBe(200)
    expect(await ledger()).toEqual([
      expect.objectContaining({
        modality: "image",
        outcome: "succeeded",
        model: "gpt-image-1",
        unit: "image",
        quantity: 1,
        detail: "1024x1024",
      }),
    ])
  })

  it("records a provider-side failure as usage, because it was probably billed", async () => {
    setProviderConfig("image", {
      protocol: "openai-compatible",
      baseUrl: "https://api.example.com/v1",
      model: "gpt-image-1",
      secret: "secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({ error: { message: "quota exhausted" } }, { status: 429 })
    )

    await generateImage(post("images/generate", { prompt: "一只猫" }))

    const [record] = await ledger()
    expect(record).toMatchObject({ outcome: "failed", quantity: 1 })
  })

  it("records a request that never left this machine as costing nothing", async () => {
    // No provider is configured, so nothing was billed — but the attempt is
    // still worth seeing on the page, since it explains a missing image.
    const response = await generateImage(post("images/generate", { prompt: "一只猫" }))

    expect(response.status).toBe(400)
    expect(await ledger()).toEqual([
      expect.objectContaining({ modality: "image", outcome: "rejected", quantity: 0 }),
    ])
  })

  it("writes nothing at all for a request rejected before it was even read", async () => {
    // A cross-origin post never becomes a generation attempt; logging it would
    // put another site's traffic into the user's own usage history.
    const rejected = await generateImage(
      new Request("http://localhost/api/images/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://attacker.example" },
        body: JSON.stringify({ prompt: "charge the victim" }),
      })
    )

    expect(rejected.status).toBe(403)
    expect(await ledger()).toEqual([])
  })
})

describe("the video route's ledger lines", () => {
  it("counts the seconds asked for when a job is accepted", async () => {
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "doubao-seedance-2-0-260128",
      secret: "secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({ id: "task-1", status: "created" })
    )

    await generateVideo(
      post("videos/generate", {
        action: "create",
        prompt: "镜头缓慢推进",
        durationSeconds: 8,
        resolution: "1080p",
      })
    )

    expect(await ledger()).toEqual([
      expect.objectContaining({
        modality: "video",
        outcome: "succeeded",
        unit: "second",
        quantity: 8,
        detail: "1080p",
      }),
    ])
  })

  it("files a failure under the model that would have been billed", async () => {
    // The browser sends no model when the server holds one. Logging its raw
    // input would file every such failure under "unknown" and split that
    // model's row in the usage table in two.
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "doubao-seedance-2-0-260128",
      secret: "secret",
    })
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("network down"))

    await generateVideo(post("videos/generate", { action: "create", prompt: "镜头推进" }))

    expect(await ledger()).toEqual([
      expect.objectContaining({
        modality: "video",
        outcome: "failed",
        model: "doubao-seedance-2-0-260128",
        provider: "ark-seedance",
      }),
    ])
  })

  it("writes exactly one line per request, never a success and a failure both", async () => {
    // The success line is written only once the response is known to be
    // shippable; anything that throws after the provider answered must leave
    // one line, not two contradictory ones.
    setProviderConfig("video", {
      protocol: "openai-compatible",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "doubao-seedance-2-0-260128",
      secret: "secret",
    })
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("network down"))

    await generateVideo(post("videos/generate", { action: "create", prompt: "镜头推进" }))

    const records = await ledger()
    expect(records).toHaveLength(1)
    expect(records.filter((entry) => entry.outcome === "succeeded")).toEqual([])
  })

  it("does not bill a job twice for being collected", async () => {
    // The charge lands when the provider accepts the job. A poll is a second
    // look at one job, so counting it would multiply the reported spend by
    // however many times the client checked.
    const response = await generateVideo(post("videos/generate", { action: "poll" }))

    expect(response.status).toBe(500)
    expect(await ledger()).toEqual([])
  })
})

describe("the text route's ledger lines", () => {
  it("records a text brief against its model", async () => {
    setProviderConfig("text", {
      protocol: "openai-compatible",
      baseUrl: "https://api.example.com/v1",
      model: "gpt-4o-mini",
      secret: "secret",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: "一段画面描述" } }] })
    )

    const response = await generateText(post("text/generate", { prompt: "写个分镜" }))

    expect(response.status).toBe(200)
    expect(await ledger()).toEqual([
      expect.objectContaining({
        modality: "text",
        outcome: "succeeded",
        model: "gpt-4o-mini",
        unit: "request",
      }),
    ])
  })

  it("records an unconfigured text provider as costing nothing", async () => {
    await generateText(post("text/generate", { prompt: "写个分镜" }))
    expect(await ledger()).toEqual([
      expect.objectContaining({ modality: "text", outcome: "rejected", quantity: 0 }),
    ])
  })
})
