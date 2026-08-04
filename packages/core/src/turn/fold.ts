import type { FinishReason, LanguageModelUsage } from 'ai'
import type { ProxyFailure } from '../failure'
import type { ProxyEvent } from './event'

export interface FoldedToolCall {
  readonly id: string
  readonly toolName: string
  /** Serialized exactly as the streaming path emits it, so the two agree byte for byte. */
  readonly argumentsJson: string
}

export interface FoldedTurn {
  readonly text: string
  readonly reasoning: string
  readonly toolCalls: readonly FoldedToolCall[]
  readonly finishReason: FinishReason | undefined
  readonly usage: LanguageModelUsage | undefined
  readonly failure: ProxyFailure | undefined
  readonly aborted: boolean
}

/**
 * Collapses a canonical event sequence into one assistant turn.
 *
 * This is the whole non-streaming implementation: every surface renders its
 * non-streaming body from the fold of the same events the streaming path
 * renders incrementally, so there is one source of truth and stream/non-stream
 * parity is a property rather than a hope.
 */
export const fold = async (events: AsyncIterable<ProxyEvent>): Promise<FoldedTurn> => {
  let text = ''
  let reasoning = ''
  let finishReason: FinishReason | undefined
  let usage: LanguageModelUsage | undefined
  let failure: ProxyFailure | undefined
  let aborted = false

  // Insertion-ordered so tool-call ordering matches the streamed index order.
  const partial = new Map<string, { toolName: string; argumentsJson: string }>()

  for await (const event of events) {
    switch (event.type) {
      case 'text-delta':
        text += event.text
        break
      case 'reasoning-delta':
        reasoning += event.text
        break
      case 'tool-input-start':
        partial.set(event.id, { toolName: event.toolName, argumentsJson: '' })
        break
      case 'tool-input-delta': {
        const entry = partial.get(event.id)
        if (entry !== undefined) entry.argumentsJson += event.delta
        break
      }
      case 'tool-call': {
        // Mirrors the streaming path: a call that never streamed its input is
        // synthesised whole; one that did keeps the fragments it accumulated.
        if (!partial.has(event.id)) {
          partial.set(event.id, {
            toolName: event.toolName,
            argumentsJson: JSON.stringify(event.input),
          })
        }
        break
      }
      case 'finish':
        finishReason = event.finishReason
        usage = event.usage
        break
      case 'error':
        failure = event.failure
        break
      case 'abort':
        aborted = true
        break
      case 'start':
      case 'text-start':
      case 'text-end':
      case 'reasoning-start':
      case 'reasoning-end':
      case 'tool-result':
        break
    }
  }

  const toolCalls = [...partial].map(([id, entry]) => ({
    id,
    toolName: entry.toolName,
    argumentsJson: entry.argumentsJson,
  }))

  return { text, reasoning, toolCalls, finishReason, usage, failure, aborted }
}
