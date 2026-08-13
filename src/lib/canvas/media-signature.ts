export type DetectedMediaSignature = {
  readonly extension: string
  readonly kind: "image" | "video"
  readonly mimeType:
    | "image/avif"
    | "image/gif"
    | "image/jpeg"
    | "image/png"
    | "image/webp"
    | "video/mp4"
    | "video/quicktime"
    | "video/webm"
}

const EXPLICIT_MP4_VIDEO_MAJOR_BRANDS = new Set(["avc1", "f4v ", "m4v "])

function matches(bytes: Uint8Array, signature: readonly number[]) {
  return (
    bytes.length >= signature.length &&
    signature.every((byte, index) => bytes[index] === byte)
  )
}

function ascii(bytes: Uint8Array, offset: number, length: number) {
  if (offset + length > bytes.length) return ""
  return String.fromCharCode(...bytes.subarray(offset, offset + length))
}

function isoBmffSignature(bytes: Uint8Array): DetectedMediaSignature | undefined {
  if (bytes.length < 16 || ascii(bytes, 4, 4) !== "ftyp") return undefined
  const boxSize = new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength
  ).getUint32(0)
  if (boxSize < 16 || boxSize > bytes.length || (boxSize - 16) % 4 !== 0) {
    return undefined
  }
  const majorBrand = ascii(bytes, 8, 4).toLowerCase()
  if (majorBrand === "avif" || majorBrand === "avis") {
    return { extension: "avif", kind: "image", mimeType: "image/avif" }
  }
  if (majorBrand === "qt  ") {
    return { extension: "mov", kind: "video", mimeType: "video/quicktime" }
  }
  if (EXPLICIT_MP4_VIDEO_MAJOR_BRANDS.has(majorBrand)) {
    return { extension: "mp4", kind: "video", mimeType: "video/mp4" }
  }
  return undefined
}

export function detectMediaSignature(
  bytes: Uint8Array
): DetectedMediaSignature | undefined {
  if (matches(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { extension: "png", kind: "image", mimeType: "image/png" }
  }
  if (matches(bytes, [0xff, 0xd8, 0xff])) {
    return { extension: "jpg", kind: "image", mimeType: "image/jpeg" }
  }
  const gif = ascii(bytes, 0, 6)
  if (gif === "GIF87a" || gif === "GIF89a") {
    return { extension: "gif", kind: "image", mimeType: "image/gif" }
  }
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return { extension: "webp", kind: "image", mimeType: "image/webp" }
  }
  const isoBmff = isoBmffSignature(bytes)
  if (isoBmff) return isoBmff
  if (matches(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    return { extension: "webm", kind: "video", mimeType: "video/webm" }
  }
  return undefined
}
