import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { persistCanvasAsset, readCanvasAsset } from "./asset-storage"

function isoBmffWithBrand(brand: string) {
  return Buffer.from([
    0x00, 0x00, 0x00, 0x18,
    0x66, 0x74, 0x79, 0x70,
    ...Buffer.from(brand, "ascii"),
    0x00, 0x00, 0x00, 0x00,
    ...Buffer.from(brand, "ascii"),
    ...Buffer.from("isom", "ascii"),
  ])
}

const temporaryRoots: string[] = []

async function temporaryRoot(prefix: string) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  temporaryRoots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) =>
      rm(root, { recursive: true, force: true })
    )
  )
})

describe("ISO-BMFF asset signatures", () => {
  it.each(["avif", "avis"])(
    "stores the signature-validated AVIF brand %s but rejects the same bytes as video",
    async (brand) => {
      const dataRoot = await temporaryRoot(`lhy-avif-${brand}-`)
      const bytes = isoBmffWithBrand(brand)
      const options = { dataRoot, repositoryRoot: process.cwd() }

      const stored = await persistCanvasAsset(
        { bytes, kind: "image", mimeType: "image/avif" },
        options
      )
      const loaded = await readCanvasAsset(stored.fileName, options)

      expect(stored.fileName).toMatch(/^[a-f0-9]{64}\.avif$/)
      expect(stored).toMatchObject({ kind: "image", mimeType: "image/avif" })
      expect(loaded).toMatchObject({ mimeType: "image/avif", source: "private" })
      expect(loaded.bytes).toEqual(bytes)
      await expect(
        persistCanvasAsset(
          { bytes, kind: "video", mimeType: "video/mp4" },
          options
        )
      ).rejects.toMatchObject({ code: "media-signature-mismatch" })
    }
  )

  it.each(["heic", "heix", "hevc", "hevx", "mif1", "msf1"])(
    "rejects the unsupported ISO-BMFF image brand %s as video/mp4",
    async (brand) => {
      const dataRoot = await temporaryRoot(`lhy-iso-bmff-${brand}-`)

      await expect(
        persistCanvasAsset(
          {
            bytes: isoBmffWithBrand(brand),
            kind: "video",
            mimeType: "video/mp4",
          },
          { dataRoot, repositoryRoot: process.cwd() }
        )
      ).rejects.toMatchObject({ code: "media-signature-mismatch" })
    }
  )

  it.each([
    "M4A ",
    "dash",
    "isom",
    "iso2",
    "iso3",
    "iso4",
    "iso5",
    "iso6",
    "mp41",
    "mp42",
    "3g2a",
    "3gp4",
    "3gp5",
  ])(
    "rejects the audio or generic ISO-BMFF brand %s declared as video/mp4",
    async (brand) => {
      const dataRoot = await temporaryRoot(`lhy-iso-bmff-generic-${brand}-`)

      await expect(
        persistCanvasAsset(
          {
            bytes: isoBmffWithBrand(brand),
            kind: "video",
            mimeType: "video/mp4",
          },
          { dataRoot, repositoryRoot: process.cwd() }
        )
      ).rejects.toMatchObject({ code: "media-signature-mismatch" })
    }
  )

  it.each(["avc1", "f4v ", "m4v "])(
    "accepts the explicitly video ISO-BMFF brand %s as video/mp4",
    async (brand) => {
      const dataRoot = await temporaryRoot(`lhy-iso-bmff-video-${brand}-`)

      await expect(
        persistCanvasAsset(
          {
            bytes: isoBmffWithBrand(brand),
            kind: "video",
            mimeType: "video/mp4",
          },
          { dataRoot, repositoryRoot: process.cwd() }
        )
      ).resolves.toMatchObject({ kind: "video", mimeType: "video/mp4" })
    }
  )
})
