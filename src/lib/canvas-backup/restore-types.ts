import type { InspectedCanvasBackup } from "./archive"
import type { RestoreJournal } from "./restore-contract"

export type RestorePreviewSource =
  | { readonly kind: "stored"; readonly backupId: string }
  | { readonly kind: "upload"; readonly bytes: Uint8Array }

export type PreviewCanvasRestoreInput = {
  readonly source: RestorePreviewSource
  readonly browserBaseRevision: string
  readonly browserSafetyBackupId?: string
}

export type CanvasRestorePreview = {
  readonly token: string
  readonly archiveSha256: string
  readonly targetRevision: string
  readonly serverBaseRevision: string
  readonly browserBaseRevision: string
  readonly expiresAt: string
  readonly canvas: InspectedCanvasBackup["canvas"]
  readonly graph: InspectedCanvasBackup["graph"]
  readonly imageCount: number
  readonly videoCount: number
  readonly warnings: readonly string[]
  readonly conflicts: readonly string[]
  readonly backupVersion: string
  readonly appVersion: string
  readonly schemaVersion: string
}

export type CanvasRestorePayload = {
  readonly journal: RestoreJournal
  readonly revision: string
  readonly canvas: InspectedCanvasBackup["canvas"]
  readonly graph: InspectedCanvasBackup["graph"]
}
