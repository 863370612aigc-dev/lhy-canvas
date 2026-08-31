import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/**
 * Point every test at a throwaway user data root.
 *
 * Routes now write a usage line as a side effect of answering, which means a
 * test that only checks a status code can still reach the disk. Without this,
 * running the suite would append to whatever ledger, assets and backups the
 * developer has on the machine — and a test that deletes a data area would
 * delete theirs. Tests that need their own root still set the variable
 * themselves; this is the floor, not a replacement.
 */
const root = mkdtempSync(join(tmpdir(), "lhy-canvas-test-data-"))
process.env.LHY_CANVAS_DATA_DIR = root

process.on("exit", () => {
  try {
    rmSync(root, { recursive: true, force: true })
  } catch {
    // A leftover temp directory is the operating system's problem, not a
    // reason to fail a green run.
  }
})
