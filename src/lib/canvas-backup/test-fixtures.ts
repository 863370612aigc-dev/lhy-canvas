import { strToU8, unzipSync, zipSync, type Zippable } from "fflate"

export const PNG_BYTES = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64"
  )
)

export const MP4_BYTES = Uint8Array.from(
  Buffer.from("00000018667479706d3476200000020069736f6d6d703432", "hex")
)

export const WEBM_BYTES = Uint8Array.from(
  Buffer.from("1a45dfa39f4286810142f7810142f2810442f38108", "hex")
)

export const pngDataUrl = `data:image/png;base64,${Buffer.from(PNG_BYTES).toString("base64")}`
export const webmDataUrl = `data:video/webm;base64,${Buffer.from(WEBM_BYTES).toString("base64")}`

export const FIXED_CREATED_AT = "2026-08-12T06:00:00.000Z"

export function makeCanvas(options: { includeSession?: boolean } = {}) {
  const records: Array<Record<string, unknown>> = [
    {
      id: "document:document",
      typeName: "document",
      gridSize: 10,
      name: "Synthetic canvas",
      meta: { retained: "document metadata" },
    },
    {
      id: "page:page",
      typeName: "page",
      name: "Page 1",
      index: "a1",
      meta: {},
    },
    {
      id: "asset:parent",
      typeName: "asset",
      type: "image",
      props: {
        w: 1,
        h: 1,
        name: "parent.png",
        isAnimated: false,
        mimeType: "image/png",
        src: pngDataUrl,
      },
      meta: { versionId: "version-parent" },
    },
    {
      id: "shape:parent",
      typeName: "shape",
      type: "image",
      parentId: "page:page",
      index: "a1",
      x: 0,
      y: 0,
      rotation: 0,
      opacity: 1,
      isLocked: false,
      props: { assetId: "asset:parent", altText: "parent prompt", w: 1, h: 1 },
      meta: { versionId: "version-parent", parentVersionId: null },
    },
    {
      id: "asset:child",
      typeName: "asset",
      type: "image",
      props: {
        w: 1,
        h: 1,
        name: "child.png",
        isAnimated: false,
        mimeType: "image/png",
        src: "/canvas-assets/child.png",
      },
      meta: { versionId: "version-child" },
    },
    {
      id: "shape:child",
      typeName: "shape",
      type: "image",
      parentId: "page:page",
      index: "a2",
      x: 2,
      y: 0,
      rotation: 0,
      opacity: 1,
      isLocked: false,
      props: { assetId: "asset:child", altText: "child prompt", w: 1, h: 1 },
      meta: { versionId: "version-child", parentVersionId: "version-parent" },
    },
    {
      id: "asset:imported",
      typeName: "asset",
      type: "image",
      props: {
        w: 1,
        h: 1,
        name: "imported.png",
        isAnimated: false,
        mimeType: "image/png",
        src: pngDataUrl,
      },
      meta: { versionId: "imported-synthetic" },
    },
    {
      id: "shape:imported",
      typeName: "shape",
      type: "image",
      parentId: "page:page",
      index: "a3",
      x: 4,
      y: 0,
      rotation: 0,
      opacity: 1,
      isLocked: false,
      props: { assetId: "asset:imported", altText: "imported prompt", w: 1, h: 1 },
      meta: { versionId: "imported-synthetic", parentVersionId: null },
    },
    {
      id: "asset:video-mp4",
      typeName: "asset",
      type: "video",
      props: {
        w: 16,
        h: 9,
        name: "clip.mp4",
        isAnimated: true,
        mimeType: "video/mp4",
        src: "/canvas-assets/clip.mp4",
      },
      meta: {},
    },
    {
      id: "shape:video-mp4",
      typeName: "shape",
      type: "video",
      parentId: "page:page",
      index: "a4",
      x: 6,
      y: 0,
      rotation: 0,
      opacity: 1,
      isLocked: false,
      props: { assetId: "asset:video-mp4", altText: "mp4 clip", w: 16, h: 9 },
      meta: { kind: "generated-video" },
    },
    {
      id: "asset:video-webm",
      typeName: "asset",
      type: "video",
      props: {
        w: 16,
        h: 9,
        name: "clip.webm",
        isAnimated: true,
        mimeType: "video/webm",
        src: webmDataUrl,
      },
      meta: {},
    },
    {
      id: "shape:video-webm",
      typeName: "shape",
      type: "video",
      parentId: "page:page",
      index: "a5",
      x: 8,
      y: 0,
      rotation: 0,
      opacity: 1,
      isLocked: false,
      props: { assetId: "asset:video-webm", altText: "webm clip", w: 16, h: 9 },
      meta: { kind: "generated-video" },
    },
    {
      id: "shape:text",
      typeName: "shape",
      type: "text",
      parentId: "page:page",
      index: "a6",
      x: 0,
      y: 10,
      rotation: 0,
      opacity: 1,
      isLocked: false,
      props: { text: "SYNTHETIC_TEXT_ß\r\nline two" },
      meta: {},
    },
  ]

  if (options.includeSession) {
    records.push(
      {
        id: "camera:page:page",
        typeName: "camera",
        x: 999,
        y: 888,
        z: 0.5,
        meta: { transient: "camera" },
      },
      {
        id: "instance_page_state:page:page",
        typeName: "instance_page_state",
        selectedShapeIds: ["shape:text"],
        meta: { transient: "selection" },
      },
      {
        id: "instance:instance",
        typeName: "instance",
        isReadonly: true,
        meta: { transient: "readonly" },
      }
    )
  }

  return {
    tldrawFileFormatVersion: 1,
    schema: { schemaVersion: 2, sequences: {} },
    records,
  }
}

export function makeVersions() {
  return [
    {
      versionId: "version-child",
      parentVersionId: "version-parent",
      prompt: "child prompt",
      feedback: "keep this exact feedback",
      src: "/canvas-assets/child.png",
      width: 1,
      height: 1,
      createdAt: "2026-08-12T05:02:03.004Z",
    },
    {
      versionId: "version-parent",
      prompt: "parent prompt",
      src: pngDataUrl,
      width: 1,
      height: 1,
      createdAt: "2026-08-12T04:02:03.004Z",
    },
    {
      versionId: "imported-synthetic",
      prompt: "imported prompt",
      src: pngDataUrl,
      width: 1,
      height: 1,
      createdAt: "2026-08-12T03:02:03.004Z",
    },
  ]
}

export function localResolver(url: string) {
  if (url === "/canvas-assets/child.png") {
    return Promise.resolve({ bytes: PNG_BYTES, mimeType: "image/png" })
  }
  if (url === "/canvas-assets/clip.mp4") {
    return Promise.resolve({ bytes: MP4_BYTES, mimeType: "video/mp4" })
  }
  throw new Error(`unexpected synthetic URL: ${url}`)
}

export function mutateZip(
  archive: Uint8Array,
  mutate: (bytes: Uint8Array, centralOffset: number, eocdOffset: number) => void
) {
  const bytes = archive.slice()
  const eocdOffset = findSignatureFromEnd(bytes, 0x06054b50)
  const centralOffset = readU32(bytes, eocdOffset + 16)
  mutate(bytes, centralOffset, eocdOffset)
  return bytes
}

export function rewriteZip(
  archive: Uint8Array,
  mutate: (files: Record<string, Uint8Array>) => void
) {
  const files = unzipSync(archive)
  mutate(files)
  const zippable: Zippable = {}
  for (const [name, bytes] of Object.entries(files)) {
    zippable[name] = [bytes, { level: 6, mtime: new Date(1980, 0, 1, 0, 0, 0) }]
  }
  return zipSync(zippable)
}

export function zipFiles(files: Record<string, Uint8Array>) {
  const zippable: Zippable = {}
  for (const [name, bytes] of Object.entries(files)) {
    zippable[name] = [bytes, { level: 6, mtime: new Date(1980, 0, 1, 0, 0, 0) }]
  }
  return zipSync(zippable)
}

export function singleFileZip(name: string, bytes = strToU8("x")) {
  return zipFiles({ [name]: bytes })
}

export function findSignatureFromEnd(bytes: Uint8Array, signature: number) {
  for (let index = bytes.length - 4; index >= 0; index -= 1) {
    if (readU32(bytes, index) === signature) return index
  }
  throw new Error(`signature ${signature.toString(16)} not found`)
}

export function readU16(bytes: Uint8Array, offset: number) {
  return bytes[offset] | (bytes[offset + 1] << 8)
}

export function readU32(bytes: Uint8Array, offset: number) {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0
}

export function writeU16(bytes: Uint8Array, offset: number, value: number) {
  bytes[offset] = value & 0xff
  bytes[offset + 1] = (value >>> 8) & 0xff
}

export function writeU32(bytes: Uint8Array, offset: number, value: number) {
  bytes[offset] = value & 0xff
  bytes[offset + 1] = (value >>> 8) & 0xff
  bytes[offset + 2] = (value >>> 16) & 0xff
  bytes[offset + 3] = (value >>> 24) & 0xff
}
