/**
 * One SSE frame.
 *
 * OpenAI's Chat Completions stream is bare `data:` frames with NO `event:` line
 * and a mandatory `data: [DONE]` terminator. Anthropic's is two-line
 * `event: <name>` + `data: {...}` with NO terminator, ending at `message_stop`.
 * Modelling the event name as optional lets one writer serve both.
 */
export interface WireFrame {
    readonly event?: string;
    readonly data: string;
}
export declare const frameOf: (data: unknown, event?: string) => WireFrame;
/** The literal OpenAI terminator. Anthropic has none — do not send it there. */
export declare const DONE: WireFrame;
export declare const encodeFrame: (frame: WireFrame) => string;
export declare const SSE_HEADERS: Readonly<Record<string, string>>;
export interface StreamOptions {
    /** Emitted when the source goes quiet, to keep proxies and Bun's idleTimeout at bay. */
    readonly heartbeat: WireFrame;
    readonly heartbeatMs: number;
    readonly signal: AbortSignal;
}
/**
 * Pumps frames into a `ReadableStream`, interleaving heartbeats during silence.
 *
 * The `finished` flag guards everything that outlives the pump — the heartbeat
 * interval and `cancel()`. It exists because **Deno fires `request.signal`'s
 * abort on successful completion** unless run with `--unstable-no-legacy-abort`,
 * and srvx's Node adapter had the identical bug; anything that treated a late
 * abort as a disconnect would misfire on every healthy response. Note it is
 * deliberately NOT part of the break condition: mid-pump, an aborted signal
 * always means the client is gone.
 */
export declare const toEventStream: (frames: AsyncIterable<WireFrame>, options: StreamOptions) => ReadableStream<Uint8Array>;
