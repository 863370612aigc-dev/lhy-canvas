import { BackupContractError } from "./schema"
import { validateArchiveEntryPath } from "./paths"

export type BackupLimits = {
  maxArchiveBytes: number
  maxCanvasBytes: number
  maxFiles: number
  maxEntryBytes: number
  maxExpandedBytes: number
  maxCompressionRatio: number
}

export const DEFAULT_BACKUP_LIMITS: Readonly<BackupLimits> = Object.freeze({
  maxArchiveBytes: 512 * 1024 * 1024,
  maxCanvasBytes: 32 * 1024 * 1024,
  maxFiles: 2048,
  maxEntryBytes: 256 * 1024 * 1024,
  maxExpandedBytes: 1024 * 1024 * 1024,
  maxCompressionRatio: 100,
})

export type ZipEntryMetadata = {
  path: string
  flags: number
  compressionMethod: 0 | 8
  crc32: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
  dataOffset: number
  creatorOs: number
  externalAttributes: number
}

export type ZipMetadata = {
  entries: ZipEntryMetadata[]
  centralDirectoryOffset: number
  centralDirectorySize: number
  expandedBytes: number
}

const LOCAL_FILE_HEADER = 0x04034b50
const CENTRAL_FILE_HEADER = 0x02014b50
const END_OF_CENTRAL_DIRECTORY = 0x06054b50
const ZIP64_END_OF_CENTRAL_DIRECTORY = 0x06064b50
const ZIP64_END_LOCATOR = 0x07064b50

export function resolveBackupLimits(overrides: Partial<BackupLimits> = {}): BackupLimits {
  const limits = { ...DEFAULT_BACKUP_LIMITS, ...overrides }
  for (const [key, value] of Object.entries(limits)) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new BackupContractError("invalid-limits", `Backup limit ${key} is invalid`)
    }
  }
  return limits
}

export function scanZipMetadata(
  archive: Uint8Array,
  limitOverrides: Partial<BackupLimits> = {}
): ZipMetadata {
  const limits = resolveBackupLimits(limitOverrides)
  if (!(archive instanceof Uint8Array)) {
    throw new BackupContractError("zip-invalid", "Backup archive is invalid")
  }
  if (archive.byteLength > limits.maxArchiveBytes) {
    throw new BackupContractError("archive-too-large", "Backup archive exceeds the input limit", 413)
  }
  if (archive.byteLength < 22) {
    throw new BackupContractError("zip-invalid", "Backup archive is invalid")
  }

  const eocdOffset = findEndOfCentralDirectory(archive)
  if (
    (eocdOffset >= 20 && readU32(archive, eocdOffset - 20) === ZIP64_END_LOCATOR) ||
    (eocdOffset >= 56 && readU32(archive, eocdOffset - 56) === ZIP64_END_OF_CENTRAL_DIRECTORY)
  ) {
    throw new BackupContractError("zip64-unsupported", "ZIP64 archives are not supported")
  }
  const diskNumber = readU16(archive, eocdOffset + 4)
  const centralDisk = readU16(archive, eocdOffset + 6)
  const entriesOnDisk = readU16(archive, eocdOffset + 8)
  const entryCount = readU16(archive, eocdOffset + 10)
  const centralDirectorySize = readU32(archive, eocdOffset + 12)
  const centralDirectoryOffset = readU32(archive, eocdOffset + 16)
  const commentLength = readU16(archive, eocdOffset + 20)

  if (eocdOffset + 22 + commentLength !== archive.length) zipInvalid()
  if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== entryCount) {
    throw new BackupContractError("zip-multi-disk", "Multi-disk ZIP archives are not supported")
  }
  if (
    entryCount === 0xffff ||
    entriesOnDisk === 0xffff ||
    centralDirectorySize === 0xffffffff ||
    centralDirectoryOffset === 0xffffffff
  ) {
    throw new BackupContractError("zip64-unsupported", "ZIP64 archives are not supported")
  }
  if (entryCount > limits.maxFiles) {
    throw new BackupContractError("file-count-limit", "Backup archive contains too many files", 413)
  }
  if (
    centralDirectoryOffset > eocdOffset ||
    centralDirectorySize > eocdOffset - centralDirectoryOffset ||
    centralDirectoryOffset + centralDirectorySize !== eocdOffset
  ) {
    zipInvalid()
  }

  const entries: ZipEntryMetadata[] = []
  const paths = new Set<string>()
  const ranges: Array<{ start: number; end: number }> = []
  let cursor = centralDirectoryOffset
  let expandedBytes = 0

  for (let index = 0; index < entryCount; index += 1) {
    ensureAvailable(archive, cursor, 46)
    if (readU32(archive, cursor) !== CENTRAL_FILE_HEADER) zipInvalid()
    const versionMadeBy = readU16(archive, cursor + 4)
    const versionNeeded = readU16(archive, cursor + 6)
    const flags = readU16(archive, cursor + 8)
    const compressionMethod = readU16(archive, cursor + 10)
    const crc32 = readU32(archive, cursor + 16)
    const compressedSize = readU32(archive, cursor + 20)
    const uncompressedSize = readU32(archive, cursor + 24)
    const nameLength = readU16(archive, cursor + 28)
    const extraLength = readU16(archive, cursor + 30)
    const entryCommentLength = readU16(archive, cursor + 32)
    const diskStart = readU16(archive, cursor + 34)
    const externalAttributes = readU32(archive, cursor + 38)
    const localHeaderOffset = readU32(archive, cursor + 42)
    const headerEnd = cursor + 46 + nameLength + extraLength + entryCommentLength
    ensureAvailable(archive, cursor, headerEnd - cursor)

    if (
      versionNeeded >= 45 ||
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff ||
      diskStart === 0xffff ||
      containsZip64Extra(archive, cursor + 46 + nameLength, extraLength)
    ) {
      throw new BackupContractError("zip64-unsupported", "ZIP64 archives are not supported")
    }
    if (diskStart !== 0) {
      throw new BackupContractError("zip-multi-disk", "Multi-disk ZIP archives are not supported")
    }
    if ((flags & (0x0001 | 0x0040 | 0x2000)) !== 0) {
      throw new BackupContractError("zip-encrypted", "Encrypted ZIP entries are not supported")
    }
    if ((flags & 0x0008) !== 0) {
      throw new BackupContractError(
        "zip-data-descriptor",
        "ZIP data descriptors are not supported"
      )
    }
    const allowedFlags = compressionMethod === 8 ? 0x0806 : 0x0800
    if ((flags & ~allowedFlags) !== 0 || (compressionMethod === 0 && (flags & 0x0006) !== 0)) {
      throw new BackupContractError("zip-flags", "ZIP entry flags are not supported")
    }
    if (compressionMethod !== 0 && compressionMethod !== 8) {
      throw new BackupContractError(
        "unsupported-compression",
        "ZIP compression method is not supported"
      )
    }

    const nameBytes = archive.subarray(cursor + 46, cursor + 46 + nameLength)
    const path = decodeEntryName(nameBytes, (flags & 0x0800) !== 0)
    if (path.endsWith("/") || (externalAttributes & 0x10) !== 0) {
      throw new BackupContractError("zip-directory-entry", "ZIP directories are not supported")
    }
    validateArchiveEntryPath(path)
    const creatorOs = versionMadeBy >>> 8
    if (creatorOs === 3 || creatorOs === 19) {
      const fileType = (externalAttributes >>> 16) & 0xf000
      if (fileType !== 0x8000) {
        throw new BackupContractError("zip-non-regular", "ZIP entry is not a regular file")
      }
    }

    const collisionKey = path.toLowerCase()
    if (paths.has(collisionKey)) {
      throw new BackupContractError("duplicate-path", "Backup archive contains duplicate paths")
    }
    paths.add(collisionKey)
    if (uncompressedSize > limits.maxEntryBytes) {
      throw new BackupContractError("entry-size-limit", "Backup entry exceeds the size limit", 413)
    }
    expandedBytes += uncompressedSize
    if (!Number.isSafeInteger(expandedBytes) || expandedBytes > limits.maxExpandedBytes) {
      throw new BackupContractError(
        "expanded-size-limit",
        "Backup expanded size exceeds the limit",
        413
      )
    }
    const ratio = compressedSize === 0 ? (uncompressedSize === 0 ? 0 : Infinity) : uncompressedSize / compressedSize
    if (ratio > limits.maxCompressionRatio) {
      throw new BackupContractError(
        "compression-ratio-limit",
        "Backup entry compression ratio exceeds the limit",
        413
      )
    }
    if (compressionMethod === 0 && compressedSize !== uncompressedSize) {
      throw new BackupContractError("zip-header-mismatch", "ZIP stored entry sizes disagree")
    }

    const local = validateLocalHeader({
      archive,
      localHeaderOffset,
      centralDirectoryOffset,
      flags,
      compressionMethod,
      crc32,
      compressedSize,
      uncompressedSize,
      nameBytes,
    })
    ranges.push({ start: localHeaderOffset, end: local.dataOffset + compressedSize })
    entries.push({
      path,
      flags,
      compressionMethod,
      crc32,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      dataOffset: local.dataOffset,
      creatorOs,
      externalAttributes,
    })
    cursor = headerEnd
  }

  if (cursor !== centralDirectoryOffset + centralDirectorySize) zipInvalid()
  ranges.sort((left, right) => left.start - right.start)
  for (let index = 1; index < ranges.length; index += 1) {
    if (ranges[index].start < ranges[index - 1].end) {
      throw new BackupContractError("zip-overlap", "ZIP entries overlap")
    }
  }

  return { entries, centralDirectoryOffset, centralDirectorySize, expandedBytes }
}

function validateLocalHeader(input: {
  archive: Uint8Array
  localHeaderOffset: number
  centralDirectoryOffset: number
  flags: number
  compressionMethod: number
  crc32: number
  compressedSize: number
  uncompressedSize: number
  nameBytes: Uint8Array
}) {
  const { archive, localHeaderOffset } = input
  ensureAvailable(archive, localHeaderOffset, 30)
  if (localHeaderOffset >= input.centralDirectoryOffset || readU32(archive, localHeaderOffset) !== LOCAL_FILE_HEADER) {
    throw new BackupContractError("zip-header-mismatch", "ZIP local header is invalid")
  }
  const localFlags = readU16(archive, localHeaderOffset + 6)
  const localMethod = readU16(archive, localHeaderOffset + 8)
  const localCrc = readU32(archive, localHeaderOffset + 14)
  const localCompressed = readU32(archive, localHeaderOffset + 18)
  const localUncompressed = readU32(archive, localHeaderOffset + 22)
  const localNameLength = readU16(archive, localHeaderOffset + 26)
  const localExtraLength = readU16(archive, localHeaderOffset + 28)
  const localEnd = localHeaderOffset + 30 + localNameLength + localExtraLength
  ensureAvailable(archive, localHeaderOffset, localEnd - localHeaderOffset)
  if (
    localFlags !== input.flags ||
    localMethod !== input.compressionMethod ||
    localCrc !== input.crc32 ||
    localCompressed !== input.compressedSize ||
    localUncompressed !== input.uncompressedSize ||
    localNameLength !== input.nameBytes.length ||
    !equalBytes(
      archive.subarray(localHeaderOffset + 30, localHeaderOffset + 30 + localNameLength),
      input.nameBytes
    )
  ) {
    throw new BackupContractError("zip-header-mismatch", "ZIP local and central headers disagree")
  }
  if (containsZip64Extra(archive, localHeaderOffset + 30 + localNameLength, localExtraLength)) {
    throw new BackupContractError("zip64-unsupported", "ZIP64 archives are not supported")
  }
  const dataOffset = localEnd
  if (
    dataOffset > input.centralDirectoryOffset ||
    input.compressedSize > input.centralDirectoryOffset - dataOffset
  ) {
    throw new BackupContractError("zip-header-mismatch", "ZIP entry data is out of bounds")
  }
  return { dataOffset }
}

function containsZip64Extra(bytes: Uint8Array, offset: number, length: number) {
  let cursor = offset
  const end = offset + length
  while (cursor < end) {
    if (cursor + 4 > end) zipInvalid()
    const id = readU16(bytes, cursor)
    const fieldLength = readU16(bytes, cursor + 2)
    cursor += 4
    if (cursor + fieldLength > end) zipInvalid()
    if (id === 0x0001) return true
    cursor += fieldLength
  }
  return false
}

function findEndOfCentralDirectory(bytes: Uint8Array) {
  const minimum = Math.max(0, bytes.length - 65_557)
  for (let offset = bytes.length - 22; offset >= minimum; offset -= 1) {
    if (readU32(bytes, offset) === END_OF_CENTRAL_DIRECTORY) return offset
  }
  return zipInvalid()
}

function decodeEntryName(bytes: Uint8Array, utf8: boolean) {
  if (!utf8 && bytes.some((byte) => byte >= 0x80)) {
    throw new BackupContractError("zip-name-encoding", "ZIP entry name encoding is not supported")
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    throw new BackupContractError("zip-name-encoding", "ZIP entry name is not valid UTF-8")
  }
}

function equalBytes(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}

function ensureAvailable(bytes: Uint8Array, offset: number, length: number) {
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(length) ||
    offset < 0 ||
    length < 0 ||
    offset > bytes.length ||
    length > bytes.length - offset
  ) {
    zipInvalid()
  }
}

function readU16(bytes: Uint8Array, offset: number) {
  ensureAvailable(bytes, offset, 2)
  return bytes[offset] | (bytes[offset + 1] << 8)
}

function readU32(bytes: Uint8Array, offset: number) {
  ensureAvailable(bytes, offset, 4)
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0
}

function zipInvalid(): never {
  throw new BackupContractError("zip-invalid", "Backup ZIP metadata is invalid")
}
