import { strToU8, zipSync } from "fflate"
import { describe, expect, it } from "vitest"

import { BackupContractError } from "./schema"
import {
  DEFAULT_BACKUP_LIMITS,
  scanZipMetadata,
  type BackupLimits,
} from "./zip-metadata"
import {
  mutateZip,
  findSignatureFromEnd,
  readU16,
  readU32,
  singleFileZip,
  writeU16,
  writeU32,
  zipFiles,
} from "./test-fixtures"

function errorCode(run: () => unknown) {
  try {
    run()
    return "none"
  } catch (error) {
    return (error as BackupContractError).code
  }
}

function withLimits(overrides: Partial<BackupLimits>) {
  return { ...DEFAULT_BACKUP_LIMITS, ...overrides }
}

function patchFlags(archive: Uint8Array, flag: number) {
  return mutateZip(archive, (bytes, central) => {
    writeU16(bytes, central + 8, readU16(bytes, central + 8) | flag)
    const local = readU32(bytes, central + 42)
    writeU16(bytes, local + 6, readU16(bytes, local + 6) | flag)
  })
}

describe("ZIP central-directory preflight", () => {
  it("exposes the named production limits", () => {
    expect(DEFAULT_BACKUP_LIMITS).toEqual({
      maxArchiveBytes: 512 * 1024 * 1024,
      maxCanvasBytes: 32 * 1024 * 1024,
      maxFiles: 2048,
      maxEntryBytes: 256 * 1024 * 1024,
      maxExpandedBytes: 1024 * 1024 * 1024,
      maxCompressionRatio: 100,
    })
  })

  it("accepts app-compatible store and deflate entries", () => {
    const archive = zipSync({
      "stored.bin": [strToU8("stored"), { level: 0 }],
      "deflated.bin": [strToU8("deflated".repeat(50)), { level: 6 }],
    })
    expect(scanZipMetadata(archive).entries.map((entry) => entry.compressionMethod).sort()).toEqual([
      0, 8,
    ])
  })

  it.each([
    ["traditional encryption", (zip: Uint8Array) => patchFlags(zip, 0x0001), "zip-encrypted"],
    ["strong encryption", (zip: Uint8Array) => patchFlags(zip, 0x0040), "zip-encrypted"],
    ["data descriptors", (zip: Uint8Array) => patchFlags(zip, 0x0008), "zip-data-descriptor"],
    [
      "multi-disk EOCD",
      (zip: Uint8Array) => mutateZip(zip, (bytes, _central, eocd) => writeU16(bytes, eocd + 4, 1)),
      "zip-multi-disk",
    ],
    [
      "ZIP64 sentinels",
      (zip: Uint8Array) =>
        mutateZip(zip, (bytes, central) => writeU32(bytes, central + 24, 0xffffffff)),
      "zip64-unsupported",
    ],
    [
      "ZIP64 extra fields",
      () =>
        zipSync({
          "safe.bin": [strToU8("x"), { extra: { 1: new Uint8Array() } }],
        }),
      "zip64-unsupported",
    ],
    [
      "ZIP64 end locators",
      (zip: Uint8Array) => {
        const eocd = findSignatureFromEnd(zip, 0x06054b50)
        const withLocator = new Uint8Array(zip.length + 20)
        withLocator.set(zip.subarray(0, eocd))
        writeU32(withLocator, eocd, 0x07064b50)
        withLocator.set(zip.subarray(eocd), eocd + 20)
        return withLocator
      },
      "zip64-unsupported",
    ],
    [
      "unsupported compression",
      (zip: Uint8Array) =>
        mutateZip(zip, (bytes, central) => {
          writeU16(bytes, central + 10, 12)
          writeU16(bytes, readU32(bytes, central + 42) + 8, 12)
        }),
      "unsupported-compression",
    ],
    [
      "local/central filename mismatch",
      (zip: Uint8Array) =>
        mutateZip(zip, (bytes, central) => {
          const local = readU32(bytes, central + 42)
          bytes[local + 30] ^= 1
        }),
      "zip-header-mismatch",
    ],
    [
      "local/central size mismatch",
      (zip: Uint8Array) =>
        mutateZip(zip, (bytes, central) => {
          const local = readU32(bytes, central + 42)
          writeU32(bytes, local + 22, readU32(bytes, local + 22) + 1)
        }),
      "zip-header-mismatch",
    ],
    [
      "local/central flag mismatch",
      (zip: Uint8Array) =>
        mutateZip(zip, (bytes, central) => {
          const local = readU32(bytes, central + 42)
          writeU16(bytes, local + 6, readU16(bytes, local + 6) | 0x0800)
        }),
      "zip-header-mismatch",
    ],
  ])("rejects %s before inflation", (_label, mutate, expected) => {
    expect(errorCode(() => scanZipMetadata(mutate(singleFileZip("safe.bin"))))).toBe(expected)
  })

  it("rejects real crafted Unix symlink attributes and accepts regular-file attributes", () => {
    const symlink = mutateZip(singleFileZip("link"), (bytes, central) => {
      writeU16(bytes, central + 4, (3 << 8) | 20)
      writeU32(bytes, central + 38, (0xa1ff << 16) >>> 0)
    })
    const regular = mutateZip(singleFileZip("file"), (bytes, central) => {
      writeU16(bytes, central + 4, (3 << 8) | 20)
      writeU32(bytes, central + 38, (0x81a4 << 16) >>> 0)
    })

    expect(errorCode(() => scanZipMetadata(symlink))).toBe("zip-non-regular")
    expect(scanZipMetadata(regular).entries).toHaveLength(1)
  })

  it("rejects directory entries", () => {
    expect(errorCode(() => scanZipMetadata(singleFileZip("directory/")))).toBe(
      "zip-directory-entry"
    )
  })

  it("rejects exact duplicates and case-insensitive path collisions", () => {
    const caseCollision = zipFiles({ "A.txt": strToU8("a"), "a.txt": strToU8("b") })
    expect(errorCode(() => scanZipMetadata(caseCollision))).toBe("duplicate-path")

    const exactDuplicate = mutateZip(
      zipFiles({ "A.txt": strToU8("a"), "B.txt": strToU8("b") }),
      (bytes, firstCentral) => {
        const firstNameLength = readU16(bytes, firstCentral + 28)
        const firstExtraLength = readU16(bytes, firstCentral + 30)
        const firstCommentLength = readU16(bytes, firstCentral + 32)
        const secondCentral =
          firstCentral + 46 + firstNameLength + firstExtraLength + firstCommentLength
        const secondLocal = readU32(bytes, secondCentral + 42)
        bytes[secondCentral + 46] = "A".charCodeAt(0)
        bytes[secondLocal + 30] = "A".charCodeAt(0)
      }
    )
    expect(errorCode(() => scanZipMetadata(exactDuplicate))).toBe("duplicate-path")
  })

  it("rejects all Windows-dangerous entry paths", () => {
    for (const path of [
      "../escape",
      "C:\\escape",
      "\\\\server\\share",
      "CON",
      "COM\u00B9.txt",
      "COM\u00B2",
      "COM\u00B3.log",
      "LPT\u00B9.txt",
      "LPT\u00B2",
      "LPT\u00B3.log",
      "safe/file:ads",
      "safe/trailing.",
      "safe\\backslash",
    ]) {
      expect(errorCode(() => scanZipMetadata(singleFileZip(path)))).toBe("invalid-path")
    }
  })

  it("enforces just-below/at/just-above archive input limits", () => {
    const zip = singleFileZip("safe.bin", strToU8("boundary"))
    expect(errorCode(() => scanZipMetadata(zip, withLimits({ maxArchiveBytes: zip.length - 1 })))).toBe(
      "archive-too-large"
    )
    expect(scanZipMetadata(zip, withLimits({ maxArchiveBytes: zip.length })).entries).toHaveLength(1)
    expect(scanZipMetadata(zip, withLimits({ maxArchiveBytes: zip.length + 1 })).entries).toHaveLength(1)
  })

  it("enforces just-below/at/just-above file count limits including 2049 entries", () => {
    const files = Object.fromEntries(
      Array.from({ length: 2049 }, (_, index) => [`f${index}.bin`, new Uint8Array()])
    )
    const zip = zipFiles(files)
    expect(errorCode(() => scanZipMetadata(zip))).toBe("file-count-limit")
    expect(errorCode(() => scanZipMetadata(zip, withLimits({ maxFiles: 2048 })))).toBe(
      "file-count-limit"
    )
    expect(scanZipMetadata(zip, withLimits({ maxFiles: 2049 })).entries).toHaveLength(2049)
    expect(scanZipMetadata(zip, withLimits({ maxFiles: 2050 })).entries).toHaveLength(2049)
  })

  it("enforces just-below/at/just-above per-entry and total expanded limits", () => {
    const zip = singleFileZip("safe.bin", strToU8("12345"))
    for (const key of ["maxEntryBytes", "maxExpandedBytes"] as const) {
      expect(errorCode(() => scanZipMetadata(zip, withLimits({ [key]: 4 })))).toMatch(
        /^(entry-size-limit|expanded-size-limit)$/
      )
      expect(scanZipMetadata(zip, withLimits({ [key]: 5 })).entries).toHaveLength(1)
      expect(scanZipMetadata(zip, withLimits({ [key]: 6 })).entries).toHaveLength(1)
    }
  })

  it("enforces just-below/at/just-above compression ratio limits", () => {
    const zip = singleFileZip("zeros.bin", new Uint8Array(10_000))
    const metadata = scanZipMetadata(zip, withLimits({ maxCompressionRatio: 100_000 }))
    const entry = metadata.entries[0]
    const ratio = entry.uncompressedSize / entry.compressedSize

    expect(
      errorCode(() => scanZipMetadata(zip, withLimits({ maxCompressionRatio: ratio - 0.000001 })))
    ).toBe("compression-ratio-limit")
    expect(scanZipMetadata(zip, withLimits({ maxCompressionRatio: ratio })).entries).toHaveLength(1)
    expect(scanZipMetadata(zip, withLimits({ maxCompressionRatio: ratio + 0.000001 })).entries).toHaveLength(1)
  })
})
