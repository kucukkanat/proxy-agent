import type { ModelMessage, SystemModelMessage, TextStreamPart, ToolSet } from 'ai';
import type { AgentSource } from './source/source';
import type { ResponseStore } from './store';
/** The subset of `AgentCallParameters` the proxy supplies. */
export interface ProxiedAgentCall {
    readonly messages: ModelMessage[];
    readonly abortSignal?: AbortSignal;
}
export interface ProxiedAgentResult {
    readonly fullStream: AsyncIterable<TextStreamPart<ToolSet>>;
}
/**
 * Exactly what the proxy touches on an AI SDK agent — declared structurally
 * rather than as `Pick<Agent<never, ToolSet>, …>`.
 *
 * The `Pick` form looks tidier but rejects every real agent: `Agent`'s `TOOLS`
 * parameter appears in `stream`'s argument type, so `ToolLoopAgent<never, {search}>`
 * is not assignable to `Agent<never, ToolSet>`. Declaring the port ourselves both
 * accepts any agent regardless of how its tools are typed, and documents the
 * whole contract in one place.
 *
 * `generate` is deliberately absent: non-streaming responses are produced by
 * folding the streaming path, so there is exactly one code path to get right.
 */
export interface ProxiedAgent {
    readonly version: 'agent-v1';
    readonly id: string | undefined;
    readonly tools: Readonly<Record<string, unknown>>;
    stream(options: ProxiedAgentCall): PromiseLike<ProxiedAgentResult>;
}
export type Surface = 'openai-chat' | 'openai-responses' | 'anthropic';
/**
 * Required per agent — there is no default, because the choice is not
 * cosmetic. Mixing server- and client-executed tools is incoherent on a
 * stateless wire protocol: server-side tool rounds never reach the client, so
 * the transcript it replays on the next turn is missing work that happened.
 */
export type ToolMode = 'client' | 'server';
/** Everything decoded from the wire, before the agent runs. */
export interface RequestContext {
    readonly request: Request;
    readonly surface: Surface;
    readonly agentId: string;
    /** The `model` string exactly as the client sent it. */
    readonly model: string;
    /** Client system/developer blocks, one entry per source block, order preserved. */
    readonly instructions: readonly SystemModelMessage[];
    readonly messages: readonly ModelMessage[];
    /** Client tools, already converted to AI SDK tools WITHOUT `execute`. Empty in `server` mode. */
    readonly clientTools: ToolSet;
    /** Aborts on client disconnect or `timeoutMs`. */
    readonly signal: AbortSignal;
}
/** A prebuilt agent, or a factory that builds one per request. */
export type AgentResolver = ProxiedAgent | ((context: RequestContext) => ProxiedAgent | PromiseLike<ProxiedAgent>);
export interface AgentEntry {
    /** A prebuilt AI SDK agent, a factory, or any `AgentSource` (e.g. `fromEveHttp`). */
    readonly agent: AgentResolver | AgentSource;
    readonly toolMode: ToolMode;
    /** Extra `model` strings routing here, e.g. `'gpt-4o'` or a pinned Claude id. */
    readonly aliases?: readonly string[];
    readonly displayName?: string;
}
/**
 * Auth is required and explicit. `'public'` is a deliberate, greppable choice
 * rather than something you get by forgetting to configure it.
 */
export type Authorize = 'public' | ((request: Request) => boolean | PromiseLike<boolean>);
export interface CountTokensInput {
    readonly model: string;
    readonly instructions: readonly SystemModelMessage[];
    readonly messages: readonly ModelMessage[];
}
export type ProxyWarning = {
    readonly kind: 'client-tools-ignored';
    readonly toolNames: readonly string[];
} | {
    readonly kind: 'lossy-conversion';
    readonly detail: string;
} | {
    readonly kind: 'step-budget-exhausted';
} | {
    readonly kind: 'usage-incomplete';
};
export interface AgentProxyConfig {
    /** Keys are agent ids, and the primary `model` strings clients send. */
    readonly agents: Readonly<Record<string, AgentEntry>>;
    readonly authorize: Authorize;
    /** @default '/v1' */
    readonly basePath?: string;
    /** @default '/agents' — also serves `{prefix}/{agentId}{basePath}/*`. */
    readonly agentPathPrefix?: string;
    /** @default all three */
    readonly surfaces?: readonly Surface[];
    /**
     * Backs `/v1/responses`'s `store` / `previous_response_id`. Defaults to an
     * in-memory store, which is per-process: a multi-process deployment needs a
     * shared one or follow-ups will miss.
     */
    readonly responseStore?: ResponseStore;
    /** @default true — also emit warnings as a response body field, not only a header. */
    readonly warningsInBody?: boolean;
    /** @default 600_000 */
    readonly timeoutMs?: number;
    /** @default 5_000 — must stay under Bun.serve's 10s idleTimeout. */
    readonly heartbeatMs?: number;
    /**
     * Omit and `POST {basePath}/messages/count_tokens` returns 404, which is safe:
     * Claude Code then estimates locally. Returning a wrong shape is worse.
     */
    readonly countTokens?: (input: CountTokensInput) => number | PromiseLike<number>;
    readonly onWarning?: (warning: ProxyWarning) => void;
}
/** A fetch handler. This IS the middleware — there is nothing else to wire up. */
export type AgentProxy = (request: Request) => Promise<Response>;
