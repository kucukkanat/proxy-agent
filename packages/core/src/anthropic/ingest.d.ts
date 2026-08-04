import type { ModelMessage, SystemModelMessage } from 'ai';
import { type Result } from 'neverthrow';
import type { WireTool } from '../agent/client-tools';
import type { ProxyFailure } from '../failure';
export interface IngestedMessages {
    readonly model: string;
    readonly instructions: readonly SystemModelMessage[];
    readonly messages: readonly ModelMessage[];
    readonly tools: readonly WireTool[];
    readonly stream: boolean;
    readonly conversationId: string | undefined;
}
export declare const ingestMessages: (body: unknown) => Result<IngestedMessages, ProxyFailure>;
