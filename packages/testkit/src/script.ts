import type { LanguageModelV4CallOptions, LanguageModelV4FinishReason } from '@ai-sdk/provider'

/** Token counts to report for a step. Anything omitted is reported as `undefined`. */
export interface ScriptedUsage {
  readonly inputTokens?: number
  readonly outputTokens?: number
  readonly cacheReadTokens?: number
  readonly cacheWriteTokens?: number
  readonly reasoningTokens?: number
}

/**
 * `chunks` controls how the value is fragmented across stream parts. Fragmentation
 * shape is a first-class test input: clients reassemble tool-call arguments by
 * concatenation, so a proxy that mishandles boundaries only fails on some splits.
 */
export type ScriptedPart =
  | { readonly type: 'text'; readonly text: string; readonly chunks?: number }
  | {
      readonly type: 'reasoning'
      readonly text: string
      readonly chunks?: number
      /** Emitted as a trailing zero-length delta carrying `providerMetadata.anthropic.signature`. */
      readonly signature?: string
    }
  | {
      readonly type: 'tool-call'
      readonly toolCallId: string
      readonly toolName: string
      readonly input: unknown
      /** A count to split evenly, or explicit fragments whose concatenation must be valid JSON. */
      readonly chunks?: number | readonly string[]
    }
  | { readonly type: 'error'; readonly error: unknown }

/** One `doStream` call — i.e. one step of an agent's tool loop. */
export interface ScriptedStep {
  readonly parts: readonly ScriptedPart[]
  /** Defaults to `tool-calls` when the step contains a tool call, else `stop`. */
  readonly finishReason?: LanguageModelV4FinishReason['unified']
  readonly usage?: ScriptedUsage
}

export interface ScriptedModelOptions {
  /** Consumed one per `doStream`/`doGenerate` call. Running out throws — never silently repeats. */
  readonly steps: readonly ScriptedStep[]
  readonly provider?: string
  readonly modelId?: string
  /** Delay between emitted parts, for exercising heartbeats and slow-stream behaviour. */
  readonly delayMs?: number
}

/** Splits `value` into `count` roughly equal pieces, preserving concatenation. */
export const splitInto = (value: string, count: number): readonly string[] => {
  if (count <= 1 || value.length === 0) return [value]
  const size = Math.ceil(value.length / count)
  const pieces: string[] = []
  for (let i = 0; i < value.length; i += size) pieces.push(value.slice(i, i + size))
  return pieces
}

/** Records every call the agent made, so tests can assert on what reached the model. */
export type RecordedCall = LanguageModelV4CallOptions
