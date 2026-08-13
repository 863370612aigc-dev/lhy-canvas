import {
  agentCanvasCommandAcknowledgementSchema,
  agentCanvasCommandBatchSchema,
  type AgentCanvasCommandAcknowledgement,
  type AgentCanvasCommandBatch,
} from "./schema"

type CanvasCommandHandler = (
  batch: AgentCanvasCommandBatch
) =>
  | AgentCanvasCommandAcknowledgement
  | Promise<AgentCanvasCommandAcknowledgement>

export type CanvasRecoveryAvailability = "pending" | "ready"

export class CanvasRecoveryPendingError extends Error {
  readonly code = "recovery-pending" as const
  readonly retryable = true as const

  constructor() {
    super("画布恢复尚未完成，写回任务将在画布就绪后重试")
    this.name = "CanvasRecoveryPendingError"
  }
}

export function isCanvasRecoveryPendingError(
  error: unknown
): error is CanvasRecoveryPendingError {
  return (
    error instanceof CanvasRecoveryPendingError ||
    (Boolean(error) &&
      typeof error === "object" &&
      (error as { code?: unknown }).code === "recovery-pending" &&
      (error as { retryable?: unknown }).retryable === true)
  )
}

export type CanvasCommandBridge = {
  publish: (
    batch: AgentCanvasCommandBatch
  ) => Promise<AgentCanvasCommandAcknowledgement>
  subscribe: (handler: CanvasCommandHandler) => () => void
  getRecoveryAvailability: () => CanvasRecoveryAvailability
  setRecoveryAvailability: (availability: CanvasRecoveryAvailability) => void
  subscribeRecoveryAvailability: (
    listener: (availability: CanvasRecoveryAvailability) => void
  ) => () => void
}

function rejectedAcknowledgement(
  batch: AgentCanvasCommandBatch,
  message: string
): AgentCanvasCommandAcknowledgement {
  return {
    batchId: batch.id,
    taskId: batch.taskId,
    status: "rejected",
    resultNodeIds: [],
    artifactNodeIds: {},
    errors: [{ message }],
  }
}

export function createCanvasCommandBridge(
  options: {
    initialRecoveryAvailability?: CanvasRecoveryAvailability
  } = {}
): CanvasCommandBridge {
  const handlers = new Set<CanvasCommandHandler>()
  const recoveryListeners = new Set<
    (availability: CanvasRecoveryAvailability) => void
  >()
  const inflight = new Map<
    string,
    Promise<AgentCanvasCommandAcknowledgement>
  >()
  let recoveryAvailability =
    options.initialRecoveryAvailability ?? "ready"

  return {
    subscribe(handler) {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    getRecoveryAvailability() {
      return recoveryAvailability
    },
    setRecoveryAvailability(availability) {
      if (availability === recoveryAvailability) return
      recoveryAvailability = availability
      for (const listener of recoveryListeners) listener(availability)
    },
    subscribeRecoveryAvailability(listener) {
      recoveryListeners.add(listener)
      return () => recoveryListeners.delete(listener)
    },
    publish(input) {
      const batch = agentCanvasCommandBatchSchema.parse(input)
      // Do not cache an acknowledgement (or even call a handler) while the
      // untouched browser/server recovery decision is unresolved. The same
      // deterministic batch ID can therefore be retried without advancing the
      // Agent task revision.
      if (recoveryAvailability !== "ready") {
        return Promise.reject(new CanvasRecoveryPendingError())
      }
      const existing = inflight.get(batch.id)
      if (existing) return existing

      const handler = handlers.values().next().value as
        | CanvasCommandHandler
        | undefined
      const application = handler
        ? Promise.resolve(handler(batch)).then((acknowledgement) =>
            agentCanvasCommandAcknowledgementSchema.parse(acknowledgement)
          )
        : Promise.resolve(
            rejectedAcknowledgement(batch, "当前没有可写入的画布")
          )

      inflight.set(batch.id, application)
      return application
    },
  }
}

export const canvasCommandBridge = createCanvasCommandBridge({
  initialRecoveryAvailability: "pending",
})
