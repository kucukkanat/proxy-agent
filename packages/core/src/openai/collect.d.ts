import { type Result } from 'neverthrow';
import type { ProxyFailure } from '../failure';
import type { FoldedTurn } from '../turn/fold';
import { type OpenAIUsage } from '../turn/usage';
export interface ChatCompletionBody {
    readonly id: string;
    readonly object: 'chat.completion';
    readonly created: number;
    readonly model: string;
    readonly choices: readonly {
        readonly index: 0;
        readonly message: {
            readonly role: 'assistant';
            readonly content: string | null;
            readonly refusal: null;
            readonly tool_calls?: readonly {
                readonly id: string;
                readonly type: 'function';
                readonly function: {
                    readonly name: string;
                    readonly arguments: string;
                };
            }[];
        };
        readonly finish_reason: string;
        readonly logprobs: null;
    }[];
    readonly usage: OpenAIUsage;
}
export interface CollectContext {
    readonly id: string;
    readonly model: string;
    readonly created: number;
}
/**
 * Renders a folded turn as a non-streaming `chat.completion`.
 *
 * `content`, `refusal` and `logprobs` are emitted as explicit `null` rather than
 * omitted: the response message type requires all three, and strict clients
 * reject a body that leaves them out.
 */
export declare const toChatCompletion: (turn: FoldedTurn, context: CollectContext) => Result<ChatCompletionBody, ProxyFailure>;
