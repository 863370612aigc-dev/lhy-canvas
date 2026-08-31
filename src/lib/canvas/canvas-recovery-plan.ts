import type { UntouchedCanvasComparison } from "@/lib/canvas-backup/current-state"

/**
 * The two comparison outcomes that stop the canvas from opening: the browser
 * holds a canvas the server has never seen, or the two disagree.
 */
export type CanvasRecoveryComparison = Extract<
  UntouchedCanvasComparison,
  { status: "browser-new" | "conflict" }
>

export type CanvasRecoveryPlan = {
  /**
   * Load the server canvas straight away, without putting the choice to the
   * user. True only when the browser holds nothing that could be lost.
   */
  readonly autoRestoreServer: boolean
  /**
   * Capture a safety copy of the browser canvas before the server canvas
   * overwrites it. Skipped only when the browser is empty.
   */
  readonly captureSafetyCopy: boolean
  /**
   * What publishing the browser canvas is acknowledging: a first sync of a
   * canvas the server never had, or deliberately overwriting the server's.
   */
  readonly publishAcknowledgement: "browser-new" | "browser-wins"
  /** The user must choose; nothing may be resolved silently. */
  readonly requiresUserChoice: boolean
}

/**
 * One decision for what to do when a canvas cannot simply open.
 *
 * Three separate expressions used to answer this: a ternary picking the
 * restore call, a five-condition effect guard deciding whether to recover
 * without asking, and another ternary picking the publish acknowledgement.
 * All three keyed off the same comparison, so a fourth case added to one
 * could silently disagree with the others — and the failure mode is
 * overwriting somebody's canvas without a safety copy.
 *
 * The one rule that must hold: skipping the safety copy and acting without
 * asking are the *same* condition — an empty browser. There is nothing to
 * save, which is exactly why there is nothing to ask about.
 */
export function resolveCanvasRecoveryPlan(
  comparison: CanvasRecoveryComparison
): CanvasRecoveryPlan {
  const browserIsEmpty =
    comparison.status === "conflict" && comparison.reason === "browser-empty"

  return {
    autoRestoreServer: browserIsEmpty,
    captureSafetyCopy: !browserIsEmpty,
    publishAcknowledgement:
      comparison.status === "browser-new" ? "browser-new" : "browser-wins",
    requiresUserChoice: !browserIsEmpty,
  }
}
