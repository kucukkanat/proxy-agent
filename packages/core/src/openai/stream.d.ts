import type { ProxyEvent } from '../turn/event';
import { type WireFrame } from '../wire/frame';
export interface ChunkContext {
    readonly id: string;
    readonly model: string;
    readonly created: number;
    readonly includeUsage: boolean;
}
/**
 * Renders canonical events as `chat.completion.chunk` frames.
 *
 * Tracks tool-call indices separately from any other numbering: OpenAI's
 * `tool_calls[].index` counts tool calls only, while Anthropic's block index
 * counts every content block. Conflating the two is the single most common bug
 * in prior-art proxies.
 */
export declare function toOpenAIStream(events: AsyncIterable<ProxyEvent>, context: ChunkContext): AsyncIterable<WireFrame>;
