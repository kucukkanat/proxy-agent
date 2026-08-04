import type { ProxyEvent } from '../turn/event';
import { type WireFrame } from '../wire/frame';
export interface ResponseContext {
    readonly id: string;
    readonly model: string;
    readonly createdAt: number;
}
/**
 * Renders canonical events as Responses API SSE.
 *
 * Unlike Chat Completions, this surface is a strict protocol rather than a bag
 * of deltas: every frame carries a monotonic `sequence_number`, and the item and
 * content-part lifecycles must open and close in order. Clients discard
 * `output_text.delta` frames that arrive before a matching `content_part.added`,
 * so skipping the scaffolding produces an empty response rather than an error.
 */
export declare function toResponsesStream(events: AsyncIterable<ProxyEvent>, context: ResponseContext): AsyncIterable<WireFrame>;
