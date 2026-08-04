import type { FinishReason, LanguageModelUsage } from 'ai'
import type { ProxyFailure } from '../failure'

/**
 * The canonical event union every wire surface renders.
 *
 * Deliberately small and id-scoped. `TextStreamPart` has 26 variants carrying
 * concerns no wire format expresses (sandboxes, approvals, raw provider frames);
 * collapsing them once here means each surface renders one shape rather than
 * re-deriving the same reductions three times.
 */
export type ProxyEvent =
  | { readonly type: 'start' }
  | { readonly type: 'text-start'; readonly id: string }
  | { readonly type: 'text-delta'; readonly id: string; readonly text: string }
  | { readonly type: 'text-end'; readonly id: string }
  | { readonly type: 'reasoning-start'; readonly id: string }
  | {
      readonly type: 'reasoning-delta'
      readonly id: string
      readonly text: string
      /** Anthropic thinking blocks are worthless unsigned — clients replay them verbatim. */
      readonly signature: string | undefined
    }
  | { readonly type: 'reasoning-end'; readonly id: string }
  | { readonly type: 'tool-input-start'; readonly id: string; readonly toolName: string }
  | { readonly type: 'tool-input-delta'; readonly id: string; readonly delta: string }
  | {
      readonly type: 'tool-call'
      readonly id: string
      readonly toolName: string
      readonly input: unknown
    }
  | {
      readonly type: 'tool-result'
      readonly id: string
      readonly toolName: string
      readonly output: unknown
      readonly isError: boolean
    }
  | {
      readonly type: 'finish'
      readonly finishReason: FinishReason
      readonly usage: LanguageModelUsage
    }
  | { readonly type: 'error'; readonly failure: ProxyFailure }
  | { readonly type: 'abort' }

export type ProxyEventType = ProxyEvent['type']

/**
 * Compile-time exhaustiveness. Reaching this at runtime is impossible unless a
 * union grew without its handler, which is exactly what we want to be a build
 * failure rather than a silently dropped wire frame.
 */
export const assertNever = (value: never, context: string): never => {
  throw new Error(`${context}: unhandled variant ${JSON.stringify(value)}`)
}
