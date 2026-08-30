import { zip, type Zippable } from "fflate"

import type { BulkExportEntry } from "./collect"

/**
 * Build the archive.
 *
 * Compression is switched off. Every file going in is a PNG, JPEG, WebP or
 * MP4 — all already compressed — so deflating them again spends seconds of CPU
 * to save a fraction of a percent, on the main thread, while the canvas is
 * still rendering. Storing them is what makes a sixty-file export feel
 * immediate.
 *
 * The async form is used rather than `zipSync` for the same reason: a
 * half-gigabyte synchronous zip freezes the tab, and a frozen tab reads as a
 * crash.
 */
export function zipExportEntries(entries: readonly BulkExportEntry[]): Promise<Uint8Array> {
  const zippable: Zippable = {}
  for (const entry of entries) {
    // A duplicate name here would silently overwrite the earlier file, so the
    // plan's position prefix is what keeps this safe.
    zippable[entry.name] = [entry.bytes, { level: 0 }]
  }

  return new Promise((resolve, reject) => {
    zip(zippable, (error, data) => {
      if (error) reject(error)
      else resolve(data)
    })
  })
}
