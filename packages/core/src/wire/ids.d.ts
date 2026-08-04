export declare const newCompletionId: () => string;
export declare const newMessageId: () => string;
export declare const newResponseId: () => string;
export declare const newRequestId: () => string;
/**
 * Echoes the agent's tool-call id back when it already fits, so a client can
 * correlate what it sees with what it later sends back. Correspondence only has
 * to hold within one request's history, so truncating an over-long id is safe.
 */
export declare const toolCallId: (agentId: string, prefix: 'call_' | 'toolu_') => string;
/** Epoch SECONDS. A millisecond value renders as the year 57000 in OpenAI clients. */
export declare const nowSeconds: () => number;
