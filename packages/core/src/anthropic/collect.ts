import { err, ok, type Result } from 'neverthrow'
import type { ProxyFailure } from '../failure'
import type { FoldedTurn } from '../turn/fold'
import { type AnthropicUsage, toAnthropicUsage } from '../turn/usage'
import { stopReasonOf } from './finish-reason'

export type AnthropicContentOut =
  /**
   * `citations` is nullable but REQUIRED on a response text block (unlike the
   * request-side `TextBlockParam`, which omits it), so it must be emitted as an
   * explicit null rather than left out.
   */
  | { readonly type: 'text'; readonly text: string; readonly citations: null }
  | {
      readonly type: 'tool_use'
      readonly id: string
      readonly name: string
      readonly input: unknown
    }

export interface MessageBody {
  readonly id: string
  readonly type: 'message'
  readonly role: 'assistant'
  readonly model: string
  readonly content: readonly AnthropicContentOut[]
  readonly stop_reason: string
  readonly stop_sequence: null
  readonly usage: AnthropicUsage
}

export interface CollectContext {
  readonly id: string
  readonly model: string
}

const EMPTY_USAGE = {
  inputTokens: undefined,
  inputTokenDetails: {
    noCacheTokens: undefined,
    cacheReadTokens: undefined,
    cacheWriteTokens: undefined,
  },
  outputTokens: undefined,
  outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
  totalTokens: undefined,
} as const

/**
 * Unlike OpenAI, Anthropic messages carry an ORDERED list of content blocks, so
 * a turn that both spoke and called tools keeps both rather than collapsing.
 */
export const toMessage = (
  turn: FoldedTurn,
  context: CollectContext,
): Result<MessageBody, ProxyFailure> => {
  if (turn.failure !== undefined) return err(turn.failure)
  if (turn.finishReason === undefined) {
    return err({ kind: 'agent-failed', message: 'The agent stream ended unexpectedly.' })
  }

  const stopReason = stopReasonOf(turn.finishReason, turn.toolCalls.length)
  if (stopReason === undefined) {
    return err({ kind: 'agent-failed', message: 'The agent run failed.' })
  }

  const content: AnthropicContentOut[] = []
  if (turn.text.length > 0) content.push({ type: 'text', text: turn.text, citations: null })
  for (const call of turn.toolCalls) {
    content.push({
      type: 'tool_use',
      id: call.id,
      name: call.toolName,
      input: parseInput(call.argumentsJson),
    })
  }

  return ok({
    id: context.id,
    type: 'message',
    role: 'assistant',
    model: context.model,
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: toAnthropicUsage(turn.usage ?? EMPTY_USAGE),
  })
}

const parseInput = (raw: string): unknown => {
  try {
    return raw.length === 0 ? {} : JSON.parse(raw)
  } catch {
    return {}
  }
}
