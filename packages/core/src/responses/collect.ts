import { err, ok, type Result } from 'neverthrow'
import type { ProxyFailure } from '../failure'
import type { FoldedTurn } from '../turn/fold'
import type { ResponseContext } from './stream'

export interface ResponseBody {
  readonly id: string
  readonly object: 'response'
  readonly created_at: number
  readonly model: string
  readonly status: 'completed'
  readonly output: readonly {
    readonly id: string
    readonly type: 'message'
    readonly role: 'assistant'
    readonly status: 'completed'
    readonly content: readonly {
      readonly type: 'output_text'
      readonly text: string
      readonly annotations: readonly never[]
    }[]
  }[]
  /** Convenience mirror of the concatenated output text, which most clients read first. */
  readonly output_text: string
  readonly usage: {
    readonly input_tokens: number
    readonly output_tokens: number
    readonly total_tokens: number
  }
}

export const toResponse = (
  turn: FoldedTurn,
  context: ResponseContext,
): Result<ResponseBody, ProxyFailure> => {
  if (turn.failure !== undefined) return err(turn.failure)
  if (turn.finishReason === undefined) {
    return err({ kind: 'agent-failed', message: 'The agent stream ended unexpectedly.' })
  }
  if (turn.finishReason === 'error' || turn.finishReason === 'other') {
    return err({ kind: 'agent-failed', message: 'The agent run failed.' })
  }

  const input = turn.usage?.inputTokens ?? 0
  const output = turn.usage?.outputTokens ?? 0

  return ok({
    id: context.id,
    object: 'response',
    created_at: context.createdAt,
    model: context.model,
    status: 'completed',
    output: [
      {
        id: `msg_${context.id.slice(-16)}`,
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: turn.text, annotations: [] }],
      },
    ],
    output_text: turn.text,
    usage: {
      input_tokens: input,
      output_tokens: output,
      total_tokens: turn.usage?.totalTokens ?? input + output,
    },
  })
}
