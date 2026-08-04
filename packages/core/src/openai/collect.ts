import { err, ok, type Result } from 'neverthrow'
import type { ProxyFailure } from '../failure'
import type { FoldedTurn } from '../turn/fold'
import { type OpenAIUsage, toOpenAIUsage } from '../turn/usage'
import { finishReasonOf } from './finish-reason'

export interface ChatCompletionBody {
  readonly id: string
  readonly object: 'chat.completion'
  readonly created: number
  readonly model: string
  readonly choices: readonly {
    readonly index: 0
    readonly message: {
      readonly role: 'assistant'
      readonly content: string | null
      readonly refusal: null
      readonly tool_calls?: readonly {
        readonly id: string
        readonly type: 'function'
        readonly function: { readonly name: string; readonly arguments: string }
      }[]
    }
    readonly finish_reason: string
    readonly logprobs: null
  }[]
  readonly usage: OpenAIUsage
}

export interface CollectContext {
  readonly id: string
  readonly model: string
  readonly created: number
}

/**
 * Renders a folded turn as a non-streaming `chat.completion`.
 *
 * `content`, `refusal` and `logprobs` are emitted as explicit `null` rather than
 * omitted: the response message type requires all three, and strict clients
 * reject a body that leaves them out.
 */
export const toChatCompletion = (
  turn: FoldedTurn,
  context: CollectContext,
): Result<ChatCompletionBody, ProxyFailure> => {
  if (turn.failure !== undefined) return err(turn.failure)
  if (turn.finishReason === undefined) {
    // No `finish` event and no error: the stream ended in a way the agent never
    // explained, which must not be reported as a successful empty completion.
    return err({ kind: 'agent-failed', message: 'The agent stream ended unexpectedly.' })
  }

  const reason = finishReasonOf(turn.finishReason, turn.toolCalls.length)
  if (reason === undefined) return err({ kind: 'agent-failed', message: 'The agent run failed.' })

  const toolCalls = turn.toolCalls.map((call) => ({
    id: call.id,
    type: 'function' as const,
    function: { name: call.toolName, arguments: call.argumentsJson },
  }))

  return ok({
    id: context.id,
    object: 'chat.completion',
    created: context.created,
    model: context.model,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          // An assistant turn that only called tools has null content, not "".
          content: turn.text.length > 0 ? turn.text : toolCalls.length > 0 ? null : '',
          refusal: null,
          ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        },
        finish_reason: reason,
        logprobs: null,
      },
    ],
    usage: toOpenAIUsage(
      turn.usage ?? {
        inputTokens: undefined,
        inputTokenDetails: {
          noCacheTokens: undefined,
          cacheReadTokens: undefined,
          cacheWriteTokens: undefined,
        },
        outputTokens: undefined,
        outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
        totalTokens: undefined,
      },
    ),
  })
}
