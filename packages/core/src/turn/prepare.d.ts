import type { ModelMessage, SystemModelMessage, ToolSet } from 'ai';
import { type Result } from 'neverthrow';
import { type WireTool } from '../agent/client-tools';
import type { ProxyFailure } from '../failure';
import type { Registry } from '../registry';
import type { ProxyWarning, RequestContext, Surface } from '../types';
import type { ProxyEvent } from './event';
export interface DecodedRequest {
    readonly model: string;
    readonly instructions: readonly SystemModelMessage[];
    readonly messages: readonly ModelMessage[];
    readonly tools: readonly WireTool[];
}
export interface PreparedTurn {
    readonly agentId: string;
    readonly serverMode: boolean;
    readonly clientTools: ToolSet;
    readonly warnings: readonly ProxyWarning[];
    /** Already guarded: in client mode, a foreign tool call becomes an error event. */
    readonly events: AsyncIterable<ProxyEvent>;
    readonly context: RequestContext;
}
/**
 * The surface-agnostic half of handling an inference request: pick the agent,
 * apply the tool mode, and start the source.
 *
 * Shared so the two wire surfaces cannot drift on any of it — a tool-mode rule
 * enforced on only one surface would be worse than none.
 */
export declare const prepareTurn: (options: {
    readonly request: Request;
    readonly registry: Registry;
    readonly pathAgentId: string | undefined;
    readonly surface: Surface;
    readonly decoded: DecodedRequest;
    readonly onWarning: ((warning: ProxyWarning) => void) | undefined;
    readonly timeoutMs: number;
}) => Result<PreparedTurn, ProxyFailure>;
