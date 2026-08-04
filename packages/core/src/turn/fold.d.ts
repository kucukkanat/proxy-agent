import type { FinishReason, LanguageModelUsage } from 'ai';
import type { ProxyFailure } from '../failure';
import type { ProxyEvent } from './event';
export interface FoldedToolCall {
    readonly id: string;
    readonly toolName: string;
    /** Serialized exactly as the streaming path emits it, so the two agree byte for byte. */
    readonly argumentsJson: string;
}
export interface FoldedTurn {
    readonly text: string;
    readonly reasoning: string;
    readonly toolCalls: readonly FoldedToolCall[];
    readonly finishReason: FinishReason | undefined;
    readonly usage: LanguageModelUsage | undefined;
    readonly failure: ProxyFailure | undefined;
    readonly aborted: boolean;
}
/**
 * Collapses a canonical event sequence into one assistant turn.
 *
 * This is the whole non-streaming implementation: every surface renders its
 * non-streaming body from the fold of the same events the streaming path
 * renders incrementally, so there is one source of truth and stream/non-stream
 * parity is a property rather than a hope.
 */
export declare const fold: (events: AsyncIterable<ProxyEvent>) => Promise<FoldedTurn>;
