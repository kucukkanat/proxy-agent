/**
 * Every way a request can fail, modelled in the type system.
 *
 * These are *expected* failures — they travel as values, never as exceptions.
 * Only genuinely unexpected throws reach the top boundary and become
 * `agent-failed`.
 */
export type ProxyFailure = {
    readonly kind: 'unauthorized';
} | {
    readonly kind: 'not-found';
    readonly path: string;
} | {
    readonly kind: 'invalid-request';
    readonly pointer: string;
    readonly message: string;
} | {
    readonly kind: 'unknown-model';
    readonly model: string;
} | {
    readonly kind: 'server-tools-in-client-mode';
    readonly agentId: string;
    readonly names: readonly string[];
} | {
    readonly kind: 'tool-name-collision';
    readonly names: readonly string[];
} | {
    readonly kind: 'unsupported';
    readonly feature: string;
} | {
    readonly kind: 'agent-failed';
    readonly message: string;
};
export declare const statusOf: (failure: ProxyFailure) => number;
export declare const messageOf: (failure: ProxyFailure) => string;
export interface OpenAIErrorBody {
    readonly error: {
        readonly message: string;
        readonly type: string;
        readonly param: string | null;
        readonly code: string | null;
    };
}
export interface AnthropicErrorBody {
    readonly type: 'error';
    readonly error: {
        readonly type: string;
        readonly message: string;
    };
    readonly request_id: string;
}
export declare const toOpenAIError: (failure: ProxyFailure) => OpenAIErrorBody;
export declare const toAnthropicError: (failure: ProxyFailure, requestId: string) => AnthropicErrorBody;
