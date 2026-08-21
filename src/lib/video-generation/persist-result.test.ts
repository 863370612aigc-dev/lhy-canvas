import { mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { persistVideoGenerationResult } from "./persist-result"
import {
  cleanupAssetResolutionFixtures,
  createBrokenAssetDataRoot,
} from "../canvas/asset-storage.test-support"

const TINY_MP4 = new Uint8Array([
  0x00, 0x00, 0x00, 0x18,
  0x66, 0x74, 0x79, 0x70,
  0x6d, 0x34, 0x76, 0x20,
  0x00, 0x00, 0x00, 0x00,
  0x69, 0x73, 0x6f, 0x6d,
  0x6d, 0x70, 0x34, 0x32,
])
const AVIF_AS_MP4 = new Uint8Array([
  0x00, 0x00, 0x00, 0x18,
  0x66, 0x74, 0x79, 0x70,
  0x61, 0x76, 0x69, 0x66,
  0x00, 0x00, 0x00, 0x00,
  0x61, 0x76, 0x69, 0x66,
  0x69, 0x73, 0x6f, 0x6d,
])
const roots: string[] = []

afterEach(async () => {
  delete process.env.LHY_CANVAS_DATA_DIR
  await cleanupAssetResolutionFixtures()
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))
  )
})

describe("persistVideoGenerationResult", () => {
  it("downloads a completed provider video into private canvas assets", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "asui-video-result-"))
    roots.push(dataRoot)
    const fetchImpl = vi.fn(async () =>
      new Response(TINY_MP4, {
        status: 200,
        headers: { "content-type": "video/mp4" },
      })
    )

    const result = await persistVideoGenerationResult(
      {
        src: "https://provider.test/signed-result.mp4?expires=soon",
        taskId: "provider-job-1",
        status: "succeeded",
      },
      { dataRoot, fetchImpl }
    )

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://provider.test/signed-result.mp4?expires=soon",
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )
    expect(result.src).toMatch(/^\/canvas-assets\/[a-f0-9]{64}\.mp4$/)
    const fileName = result.src.slice("/canvas-assets/".length)
    expect(
      new Uint8Array(
        await readFile(join(dataRoot, "data", "canvas-assets", fileName))
      )
    ).toEqual(TINY_MP4)
  })

  it("deduplicates provider results with identical bytes", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "asui-video-dedup-"))
    roots.push(dataRoot)
    const fetchImpl = vi.fn(async () =>
      new Response(TINY_MP4, {
        status: 200,
        headers: { "content-type": "video/mp4" },
      })
    )

    const first = await persistVideoGenerationResult(
      { src: "https://provider.test/one.mp4", taskId: "one" },
      { dataRoot, fetchImpl }
    )
    const second = await persistVideoGenerationResult(
      { src: "https://provider.test/two.mp4", taskId: "two" },
      { dataRoot, fetchImpl }
    )

    expect(second.src).toBe(first.src)
    expect(await readdir(join(dataRoot, "data", "canvas-assets"))).toHaveLength(1)
  })

  it("does not download an already persisted canvas video", async () => {
    const fetchImpl = vi.fn()
    const result = await persistVideoGenerationResult(
      { src: "/canvas-assets/video-existing.mp4", taskId: "job-existing" },
      { dataRoot: "/unused", fetchImpl }
    )

    expect(result.src).toBe("/canvas-assets/video-existing.mp4")
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("persists a bounded provider base64 video result without a remote download", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "asui-video-data-result-"))
    roots.push(dataRoot)
    const fetchImpl = vi.fn()
    const result = await persistVideoGenerationResult({
      src: `data:video/mp4;base64,${Buffer.from(TINY_MP4).toString("base64")}`,
      taskId: "vertex-bytes",
    }, { dataRoot, fetchImpl })

    expect(result.src).toMatch(/^\/canvas-assets\/[a-f0-9]{64}\.mp4$/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("rejects non-video and timed-out provider responses", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "asui-video-errors-"))
    roots.push(dataRoot)

    await expect(
      persistVideoGenerationResult(
        { src: "https://provider.test/not-video", taskId: "wrong-mime" },
        {
          dataRoot,
          fetchImpl: vi.fn(async () =>
            new Response("not video", {
              headers: { "content-type": "text/html" },
            })
          ),
        }
      )
    ).rejects.toThrow("视频")

    const timeoutFetch = vi.fn(
      async (_input: string | URL | Request, init?: RequestInit): Promise<Response> =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true }
          )
        })
    )
    await expect(
      persistVideoGenerationResult(
        { src: "https://provider.test/slow", taskId: "timeout" },
        { dataRoot, fetchImpl: timeoutFetch, timeoutMs: 5 }
      )
    ).rejects.toThrow("超时")
  })

  it.each([
    "https://127.0.0.1/video.mp4",
    "https://169.254.169.254/latest/meta-data",
    "http://10.0.0.8/private.mp4",
  ])("rejects private or plaintext provider result URLs: %s", async (src) => {
    const fetchImpl = vi.fn()
    await expect(persistVideoGenerationResult({ src, taskId: "ssrf" }, { fetchImpl })).rejects.toThrow(/安全|保存|地址/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("validates every redirect before downloading provider media", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "asui-video-redirect-"))
    roots.push(dataRoot)
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(null, {
      status: 302,
      headers: { location: "https://127.0.0.1/private.mp4" },
    }))
    await expect(persistVideoGenerationResult({
      src: "https://provider.test/result.mp4",
      taskId: "redirect-ssrf",
    }, { dataRoot, fetchImpl })).rejects.toThrow(/安全|保存|地址/)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it("rejects an AVIF ISO-BMFF payload declared as video/mp4", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "asui-video-avif-"))
    roots.push(dataRoot)

    await expect(
      persistVideoGenerationResult(
        { src: "https://provider.test/fake.mp4", taskId: "avif" },
        {
          dataRoot,
          fetchImpl: vi.fn(async () =>
            new Response(AVIF_AS_MP4, {
              headers: { "content-type": "video/mp4" },
            })
          ),
        }
      )
    ).rejects.toThrow("不能安全保存")
  })

  it("redacts a broken private storage junction", async () => {
    const dataRoot = await createBrokenAssetDataRoot("video-persist-broken")
    await expect(
      persistVideoGenerationResult(
        { src: "https://provider.test/video.mp4", taskId: "broken" },
        {
          fetchImpl: vi.fn(async () =>
            new Response(TINY_MP4, {
              headers: { "content-type": "video/mp4" },
            })
          ),
        }
      )
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(Error)
      expect(String(error)).not.toContain(dataRoot)
      return true
    })
  })
})
