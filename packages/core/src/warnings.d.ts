import type { ProxyWarning } from './types';
export declare const WARNING_HEADER = "x-agent-proxy-warning";
/**
 * Neither wire format has a warnings field, so warnings travel two ways.
 *
 * The header is the guaranteed channel — it precedes the body, so it works
 * identically for streaming and non-streaming, and both official SDKs expose
 * response headers. The body field is the discoverable one, for whoever is
 * actually reading the response; it is opt-out because a strict-parsing client
 * could reject an unexpected key.
 */
export declare const warningHeader: (warnings: readonly ProxyWarning[]) => Record<string, string>;
export interface WarningBody {
    readonly kind: string;
    readonly message: string;
}
export declare const warningBody: (warnings: readonly ProxyWarning[]) => readonly WarningBody[];
