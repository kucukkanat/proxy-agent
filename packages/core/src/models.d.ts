import type { Registry } from './registry';
/**
 * `GET {base}/models` is claimed by BOTH surfaces at the same path with
 * structurally different envelopes, so we emit a superset that satisfies both:
 * OpenAI reads `object`/`data[].id`/`created`/`owned_by`; Anthropic reads
 * `data[].id`/`display_name` plus `first_id`/`last_id`/`has_more`.
 *
 * Only the *id form* has to differ, because Anthropic clients discard any model
 * whose id does not start with `claude` or `anthropic` — so an agent named
 * `coder` would silently never appear in Claude Code's picker.
 */
export interface ModelEntry {
    readonly id: string;
    readonly object: 'model';
    readonly type: 'model';
    readonly created: number;
    readonly created_at: string;
    readonly owned_by: string;
    readonly display_name: string;
}
export interface ModelListBody {
    readonly object: 'list';
    readonly data: readonly ModelEntry[];
    readonly has_more: false;
    readonly first_id: string | null;
    readonly last_id: string | null;
}
/**
 * Anthropic clients announce themselves: the SDK always sends `anthropic-version`,
 * and Claude Code's discovery request sends `x-api-key`. OpenAI clients send
 * neither.
 */
export declare const wantsAnthropicShape: (request: Request) => boolean;
export declare const listModels: (registry: Registry, createdAt: number, anthropic: boolean) => ModelListBody;
export declare const findModel: (registry: Registry, id: string, createdAt: number, anthropic: boolean) => ModelEntry | undefined;
