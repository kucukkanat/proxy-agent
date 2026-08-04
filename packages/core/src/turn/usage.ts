import type { LanguageModelUsage } from 'ai'

/**
 * The ONLY module permitted to name `LanguageModelUsage` fields.
 *
 * Two things make this worth isolating. Every count is `number | undefined`
 * while both wire formats require plain numbers, so the coercion has to happen
 * somewhere consistent. And in AI SDK v7 `usage` is ALREADY summed across all
 * steps (`totalUsage` is a deprecated alias) — the inverse of v5 — so carrying
 * v5 intuition anywhere else in the codebase would double-count.
 */

export interface OpenAIUsage {
  readonly prompt_tokens: number
  readonly completion_tokens: number
  readonly total_tokens: number
  readonly prompt_tokens_details: { readonly cached_tokens: number }
  readonly completion_tokens_details: { readonly reasoning_tokens: number }
}

export interface AnthropicUsage {
  readonly input_tokens: number
  readonly output_tokens: number
  readonly cache_read_input_tokens: number
  readonly cache_creation_input_tokens: number
}

/** True when any count the wire formats require was missing. */
export const isIncomplete = (usage: LanguageModelUsage): boolean =>
  usage.inputTokens === undefined || usage.outputTokens === undefined

/** OpenAI's `prompt_tokens` INCLUDES cached tokens. */
export const toOpenAIUsage = (usage: LanguageModelUsage): OpenAIUsage => {
  const prompt = usage.inputTokens ?? 0
  const completion = usage.outputTokens ?? 0
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: usage.totalTokens ?? prompt + completion,
    prompt_tokens_details: { cached_tokens: usage.inputTokenDetails.cacheReadTokens ?? 0 },
    completion_tokens_details: {
      reasoning_tokens: usage.outputTokenDetails.reasoningTokens ?? 0,
    },
  }
}

/**
 * Anthropic's `input_tokens` EXCLUDES cached tokens — the opposite of OpenAI.
 *
 * Prefer the provider's own uncached count; fall back to subtracting. Prior-art
 * proxies almost universally skip this and over-report Anthropic input by the
 * cache-read amount.
 */
export const toAnthropicUsage = (usage: LanguageModelUsage): AnthropicUsage => {
  const cacheRead = usage.inputTokenDetails.cacheReadTokens ?? 0
  const cacheWrite = usage.inputTokenDetails.cacheWriteTokens ?? 0
  const total = usage.inputTokens ?? 0
  return {
    input_tokens:
      usage.inputTokenDetails.noCacheTokens ?? Math.max(0, total - cacheRead - cacheWrite),
    output_tokens: usage.outputTokens ?? 0,
    cache_read_input_tokens: cacheRead,
    cache_creation_input_tokens: cacheWrite,
  }
}
