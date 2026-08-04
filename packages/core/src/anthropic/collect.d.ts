import { type Result } from 'neverthrow';
import type { ProxyFailure } from '../failure';
import type { FoldedTurn } from '../turn/fold';
import { type AnthropicUsage } from '../turn/usage';
export type AnthropicContentOut = 
/**
 * `citations` is nullable but REQUIRED on a response text block (unlike the
 * request-side `TextBlockParam`, which omits it), so it must be emitted as an
 * explicit null rather than left out.
 */
{
    readonly type: 'text';
    readonly text: string;
    readonly citations: null;
} | {
    readonly type: 'tool_use';
    readonly id: string;
    readonly name: string;
    readonly input: unknown;
};
export interface MessageBody {
    readonly id: string;
    readonly type: 'message';
    readonly role: 'assistant';
    readonly model: string;
    readonly content: readonly AnthropicContentOut[];
    readonly stop_reason: string;
    readonly stop_sequence: null;
    readonly usage: AnthropicUsage;
}
export interface CollectContext {
    readonly id: string;
    readonly model: string;
}
/**
 * Unlike OpenAI, Anthropic messages carry an ORDERED list of content blocks, so
 * a turn that both spoke and called tools keeps both rather than collapsing.
 */
export declare const toMessage: (turn: FoldedTurn, context: CollectContext) => Result<MessageBody, ProxyFailure>;
