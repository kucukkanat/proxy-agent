import type { ModelMessage, SystemModelMessage } from 'ai';
import { type Result } from 'neverthrow';
import type { WireTool } from '../agent/client-tools';
import type { ProxyFailure } from '../failure';
export interface IngestedResponses {
    readonly model: string;
    readonly instructions: readonly SystemModelMessage[];
    readonly messages: readonly ModelMessage[];
    readonly tools: readonly WireTool[];
    readonly stream: boolean;
    readonly store: boolean;
    readonly previousResponseId: string | undefined;
}
export declare const ingestResponses: (body: unknown) => Result<IngestedResponses, ProxyFailure>;
