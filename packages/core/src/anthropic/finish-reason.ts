import type { FinishReason } from 'ai'

export type AnthropicStopReason =
  | 'end_turn'
  | 'max_tokens'
  | 'stop_sequence'
  | 'tool_use'
  | 'refusal'

/**
 * Shared by the streaming and non-streaming paths so they cannot disagree.
 *
 * Mirrors the OpenAI mapping's two traps: `tool-calls` with nothing surfaced is
 * step-budget exhaustion, reported as `max_tokens` rather than a `tool_use` with
 * no tool block; and `error`/`other` return undefined so they become an error
 * event instead of a stop reason that reads as success.
 *
 * `pause_turn` and `model_context_window_exceeded` exist on the wire but have no
 * AI SDK equivalent, so we never synthesise them.
 */
export const stopReasonOf = (
  reason: FinishReason,
  surfacedToolCalls: number,
): AnthropicStopReason | undefined => {
  switch (reason) {
    case 'stop':
      return 'end_turn'
    case 'length':
      return 'max_tokens'
    case 'content-filter':
      return 'refusal'
    case 'tool-calls':
      return surfacedToolCalls > 0 ? 'tool_use' : 'max_tokens'
    case 'error':
    case 'other':
      return undefined
  }
}
