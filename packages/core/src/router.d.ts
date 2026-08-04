import type { Surface } from './types';
export type Route = {
    readonly kind: 'chat-completions';
    readonly surface: 'openai-chat';
} | {
    readonly kind: 'responses';
    readonly surface: 'openai-responses';
} | {
    readonly kind: 'messages';
    readonly surface: 'anthropic';
} | {
    readonly kind: 'count-tokens';
    readonly surface: 'anthropic';
} | {
    readonly kind: 'models';
} | {
    readonly kind: 'model';
    readonly id: string;
} | {
    readonly kind: 'probe';
};
export interface RouteMatch {
    readonly route: Route;
    /** Set when the request came in via the per-agent path prefix, which wins over `model`. */
    readonly agentId: string | undefined;
    readonly method: string;
}
export interface RouterOptions {
    readonly basePath: string;
    readonly agentPathPrefix: string;
}
/** The surface a route belongs to, or undefined for surface-agnostic routes. */
export declare const surfaceOf: (route: Route) => Surface | undefined;
/**
 * Matches on the PATHNAME only.
 *
 * Claude Code posts inference to `/v1/messages?beta=true`, so any matcher that
 * considers the query string — or compares full URLs — 404s every real request.
 */
export declare const matchRoute: (method: string, pathname: string, options: RouterOptions) => RouteMatch | undefined;
