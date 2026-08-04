import type { LanguageModelUsage } from 'ai';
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
    readonly prompt_tokens: number;
    readonly completion_tokens: number;
    readonly total_tokens: number;
    readonly prompt_tokens_details: {
        readonly cached_tokens: number;
    };
    readonly completion_tokens_details: {
        readonly reasoning_tokens: number;
    };
}
export interface AnthropicUsage {
    readonly input_tokens: number;
    readonly output_tokens: number;
    readonly cache_read_input_tokens: number;
    readonly cache_creation_input_tokens: number;
}
/** True when any count the wire formats require was missing. */
export declare const isIncomplete: (usage: LanguageModelUsage) => boolean;
/** OpenAI's `prompt_tokens` INCLUDES cached tokens. */
export declare const toOpenAIUsage: (usage: LanguageModelUsage) => OpenAIUsage;
/**
 * Anthropic's `input_tokens` EXCLUDES cached tokens — the opposite of OpenAI.
 *
 * Prefer the provider's own uncached count; fall back to subtracting. Prior-art
 * proxies almost universally skip this and over-report Anthropic input by the
 * cache-read amount.
 */
export declare const toAnthropicUsage: (usage: LanguageModelUsage) => AnthropicUsage;
