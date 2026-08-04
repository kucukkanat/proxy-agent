import type { FinishReason } from 'ai'

export type OpenAIFinishReason = 'stop' | 'length' | 'content_filter' | 'tool_calls'

/**
 * `finish_reason` is not a total function of `FinishReason`, and both the
 * streaming and non-streaming paths must agree, so it lives here rather than in
 * either one.
 *
 * `tool-calls` with no surfaced call is real: it is what the default
 * `stopWhen: isStepCount(20)` produces when the step budget runs out mid-loop.
 * Emitting `tool_calls` with an empty array hangs client agent loops, so budget
 * exhaustion is reported as `length`.
 *
 * `error` and `other` return undefined — they must become an error frame, never
 * a finish reason. A client that sees `stop` treats a failed run as a success.
 */
export const finishReasonOf = (
  reason: FinishReason,
  surfacedToolCalls: number,
): OpenAIFinishReason | undefined => {
  switch (reason) {
    case 'stop':
      return 'stop'
    case 'length':
      return 'length'
    case 'content-filter':
      return 'content_filter'
    case 'tool-calls':
      return surfacedToolCalls > 0 ? 'tool_calls' : 'length'
    case 'error':
    case 'other':
      return undefined
  }
}
