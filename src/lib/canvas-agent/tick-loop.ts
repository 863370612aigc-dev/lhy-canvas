import type { AgentTaskStatus } from "./task-schema"

/**
 * How many transitions one request may carry. The preparatory run is six
 * transitions long; the cap exists so a status that fails to advance can never
 * spin the server, not to ration normal work.
 */
export const MAX_TICKS_PER_REQUEST = 12

export type AgentTickYieldReason =
  /** The task is finished, one way or another. */
  | "terminal"
  /** The user has to answer before anything else happens. */
  | "awaiting-confirmation"
  /** Only the browser can write the result onto the canvas. */
  | "writing-canvas"
  /** The next tick is a provider generation; the client paces those. */
  | "provider-work"
  /** The status did not move, so ticking again would repeat the same work. */
  | "no-progress"
  /** The safety cap ran out. */
  | "budget"

export type AgentTickDecision =
  | { readonly continue: true }
  | { readonly continue: false; readonly reason: AgentTickYieldReason }

const TERMINAL: ReadonlySet<AgentTaskStatus> = new Set<AgentTaskStatus>([
  "completed",
  "partially-completed",
  "failed",
  "cancelled",
])

/**
 * Whether the server should keep advancing a task inside one request.
 *
 * The task machine moves one status per tick, and the browser used to drive
 * every one of them: a fresh task walks queued → understanding → reading-skill
 * → reading-canvas → compiling-prompt → planning before any generation starts,
 * and each of those cost a full round-trip plus the client's pacing delay even
 * though several of them do nothing but read a file. Carrying that run inside
 * one request removes the waiting without changing the machine — every status
 * is still written in order, so the task list still shows each step.
 *
 * What is deliberately *not* batched is anything the client owns or paces:
 *
 * - `executing` runs one generation per tick. Batching those would stretch a
 *   single request across several provider calls, risk a gateway timeout, and
 *   hide per-step progress until the whole plan finished.
 * - `writing-canvas` needs the browser; only it holds the editor.
 * - `awaiting-confirmation` needs the user.
 *
 * `no-progress` is the backstop: if a status ever fails to advance itself,
 * this stops rather than repeating the same tick until the cap runs out.
 */
export function decideNextAgentTick(input: {
  readonly status: AgentTaskStatus
  readonly previousStatus: AgentTaskStatus
  readonly ticksUsed: number
  readonly maxTicks?: number
}): AgentTickDecision {
  if (TERMINAL.has(input.status)) return { continue: false, reason: "terminal" }
  if (input.status === "awaiting-confirmation") {
    return { continue: false, reason: "awaiting-confirmation" }
  }
  if (input.status === "writing-canvas") {
    return { continue: false, reason: "writing-canvas" }
  }
  if (input.status === "executing") {
    return { continue: false, reason: "provider-work" }
  }
  if (input.status === input.previousStatus) {
    return { continue: false, reason: "no-progress" }
  }
  if (input.ticksUsed >= (input.maxTicks ?? MAX_TICKS_PER_REQUEST)) {
    return { continue: false, reason: "budget" }
  }
  return { continue: true }
}
