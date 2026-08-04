import type { ModelMessage, SystemModelMessage } from 'ai';
import { type Result } from 'neverthrow';
import type { WireTool } from '../agent/client-tools';
import type { ProxyFailure } from '../failure';
export interface IngestedRequest {
    readonly model: string;
    /** System and `developer` blocks, hoisted out of the message list, order preserved. */
    readonly instructions: readonly SystemModelMessage[];
    readonly messages: readonly ModelMessage[];
    readonly tools: readonly WireTool[];
    readonly stream: boolean;
    readonly includeUsage: boolean;
}
export declare const ingestChatCompletion: (body: unknown) => Result<IngestedRequest, ProxyFailure>;
