import { type ToolSet } from 'ai';
import { type Result } from 'neverthrow';
import type { ProxyFailure } from '../failure';
export interface WireTool {
    readonly name: string;
    readonly description?: string | undefined;
    readonly parameters: unknown;
}
/**
 * Converts caller-declared tools into AI SDK tools **without** an `execute`.
 *
 * That omission is the whole mechanism: a tool with no executor is a documented
 * loop-exit condition, so the agent surfaces the call and stops instead of
 * running it — which is exactly `finish_reason: "tool_calls"`. No proxy-side
 * interception is involved.
 *
 * `dynamicTool` is the right primitive because caller tool names and shapes are
 * only known at runtime, so there is no static `ToolSet` type to satisfy.
 */
export declare const toClientTools: (tools: readonly WireTool[]) => Result<ToolSet, ProxyFailure>;
/**
 * The per-request half of the tool-mode invariant.
 *
 * The construction-time check only sees prebuilt agents; a factory or a
 * `prepareCall` hook can still install server-side tools we never saw. Checking
 * the names actually emitted catches those, and catches them as a typed failure
 * rather than as a tool call the caller cannot possibly execute.
 */
export declare const assertClientToolsOnly: (emittedToolNames: readonly string[], clientTools: ToolSet, agentId: string) => ProxyFailure | undefined;
