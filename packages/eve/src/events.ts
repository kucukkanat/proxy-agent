/**
 * The subset of eve's `MessageStreamEvent` union this adapter reads.
 *
 * Declared locally rather than imported from `eve` so the normaliser compiles
 * without the peer installed, and so a shape change in a 0.30.x patch surfaces
 * as a test failure here rather than a type error deep in a consumer's build.
 * Every field below was verified against a running eve 0.30.4.
 */
export interface EventMeta {
  readonly at: string
  /** Unique per emission. Retried steps re-emit with NEW ids and the same turnId. */
  readonly id: string
}

export interface EveUsage {
  readonly inputTokens?: number
  readonly outputTokens?: number
  readonly cacheReadTokens?: number
  readonly cacheWriteTokens?: number
  readonly costUsd?: number
}

/** eve's own finish reasons, which happen to match the AI SDK's spelling. */
export type EveFinishReason =
  | 'content-filter'
  | 'error'
  | 'length'
  | 'other'
  | 'stop'
  | 'tool-calls'

export type EveStreamEvent = { readonly meta: EventMeta } & (
  | { readonly type: 'session.started'; readonly data: unknown }
  | { readonly type: 'turn.started'; readonly data: { readonly turnId: string } }
  | { readonly type: 'message.received'; readonly data: unknown }
  | { readonly type: 'step.started'; readonly data: { readonly stepIndex: number } }
  | {
      readonly type: 'message.appended'
      readonly data: {
        readonly messageDelta: string
        readonly messageSoFar: string
        readonly stepIndex: number
      }
    }
  | {
      readonly type: 'message.completed'
      readonly data: { readonly finishReason: EveFinishReason; readonly message: string | null }
    }
  | {
      readonly type: 'reasoning.appended'
      readonly data: { readonly reasoningDelta?: string; readonly messageDelta?: string }
    }
  | { readonly type: 'reasoning.completed'; readonly data: unknown }
  | {
      readonly type: 'step.completed'
      readonly data: { readonly finishReason: EveFinishReason; readonly usage?: EveUsage }
    }
  | { readonly type: 'turn.completed'; readonly data: unknown }
  | { readonly type: 'turn.failed'; readonly data: { readonly error?: unknown } }
  | { readonly type: 'step.failed'; readonly data: { readonly error?: unknown } }
  | { readonly type: 'session.failed'; readonly data?: { readonly error?: unknown } }
  | { readonly type: 'session.waiting'; readonly data: { readonly continuationToken: string } }
  | { readonly type: 'session.completed'; readonly data?: unknown }
  | {
      readonly type: 'actions.requested'
      readonly data: {
        readonly actions?: readonly {
          readonly id?: string
          readonly name?: string
          readonly input?: unknown
        }[]
      }
    }
  | { readonly type: 'action.result'; readonly data: unknown }
  | {
      readonly type: 'authorization.required'
      readonly data: { readonly connection?: string; readonly url?: string }
    }
  | { readonly type: 'input.requested'; readonly data: unknown }
  | { readonly type: string; readonly data?: unknown }
)

/**
 * The only events that end a turn.
 *
 * `message.completed` is NOT one of them: interim assistant narration before a
 * tool call is flushed as its own `message.completed` with
 * `finishReason: 'tool-calls'`, so a reader that stops there truncates the turn.
 */
export const isTurnBoundary = (event: EveStreamEvent): boolean =>
  event.type === 'session.completed' ||
  event.type === 'session.failed' ||
  event.type === 'session.waiting'

export const isFailure = (event: EveStreamEvent): boolean =>
  event.type === 'session.failed' || event.type === 'step.failed' || event.type === 'turn.failed'
