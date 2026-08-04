import type { AgentEntry } from './types';
export interface ResolvedAgent {
    readonly id: string;
    readonly entry: AgentEntry;
}
export interface Registry {
    readonly ids: readonly string[];
    readonly get: (id: string) => AgentEntry | undefined;
    /** Resolves a client-supplied `model` string. Returns undefined rather than guessing. */
    readonly byModel: (model: string) => ResolvedAgent | undefined;
    /** The id advertised on the Anthropic surface, which must look like a Claude model. */
    readonly anthropicId: (id: string) => string;
}
export declare const buildRegistry: (agents: Readonly<Record<string, AgentEntry>>) => Registry;
