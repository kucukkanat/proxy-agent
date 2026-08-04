import type { ProxyEvent } from '../turn/event';
import { type WireFrame } from '../wire/frame';
export interface MessageContext {
    readonly id: string;
    readonly model: string;
    /** 'signed-only' drops thinking blocks that arrive without a signature. */
    readonly reasoning: 'signed-only' | 'omit';
}
export declare function toAnthropicStream(events: AsyncIterable<ProxyEvent>, context: MessageContext): AsyncIterable<WireFrame>;
