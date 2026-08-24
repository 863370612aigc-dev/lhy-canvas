/**
 * Names the pixel size a download will actually produce.
 *
 * Resizing a node changes only the frame and the child shape's `w`/`h` — the
 * asset bytes are never re-encoded — so the downloaded file keeps the
 * resolution it was generated at. That is invisible from the canvas, where the
 * node may have been dragged to any size, so the control says the number
 * instead of asking the user to trust it.
 */
export type OriginalMediaDimensions = Readonly<{
  readonly width: number
  readonly height: number
}>

export function formatOriginalDownloadLabel(
  base: string,
  dimensions?: OriginalMediaDimensions | null
): string {
  if (!dimensions) return base
  const { width, height } = dimensions
  if (!Number.isFinite(width) || !Number.isFinite(height)) return base
  if (width <= 0 || height <= 0) return base
  return `${base}（${Math.round(width)} × ${Math.round(height)}）`
}
