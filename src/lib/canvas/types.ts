/**
 * A tldraw `shape.meta` value. Declared here rather than imported from
 * @tldraw/utils, which is only a transitive dependency; structural typing
 * keeps this compatible with whatever version tldraw resolves to.
 */
export type CanvasMetaValue =
  | boolean
  | null
  | string
  | number
  | CanvasMetaValue[]
  | CanvasMeta
export interface CanvasMeta {
  [key: string]: CanvasMetaValue | undefined
}

export type Bounds = {
  x: number
  y: number
  w: number
  h: number
}

export type NormalizedBounds = Bounds

export type CanvasSize = {
  width: number
  height: number
}

export type GenerationStatus = "idle" | "generating" | "editing" | "success" | "error"

export type ImageVersion = {
  versionId: string
  parentVersionId?: string
  prompt: string
  feedback?: string
  src: string
  width: number
  height: number
  createdAt: string
}

export type ReferenceImage = {
  id: string
  name: string
  src: string
  mediaType?: "image" | "video"
  mimeType?: string
}

export type CanvasSelection = {
  shapeId: string
  versionId?: string
  kind: "holder" | "image" | "video" | "text" | "other"
}
