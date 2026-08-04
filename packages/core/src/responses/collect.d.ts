import { type Result } from 'neverthrow';
import type { ProxyFailure } from '../failure';
import type { FoldedTurn } from '../turn/fold';
import type { ResponseContext } from './stream';
export interface ResponseBody {
    readonly id: string;
    readonly object: 'response';
    readonly created_at: number;
    readonly model: string;
    readonly status: 'completed';
    readonly output: readonly {
        readonly id: string;
        readonly type: 'message';
        readonly role: 'assistant';
        readonly status: 'completed';
        readonly content: readonly {
            readonly type: 'output_text';
            readonly text: string;
            readonly annotations: readonly never[];
        }[];
    }[];
    /** Convenience mirror of the concatenated output text, which most clients read first. */
    readonly output_text: string;
    readonly usage: {
        readonly input_tokens: number;
        readonly output_tokens: number;
        readonly total_tokens: number;
    };
}
export declare const toResponse: (turn: FoldedTurn, context: ResponseContext) => Result<ResponseBody, ProxyFailure>;
