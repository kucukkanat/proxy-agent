import type { TextStreamPart, ToolSet } from 'ai';
import { type ProxyEvent } from './event';
/**
 * `TextStreamPart` -> `ProxyEvent`, exhaustively.
 *
 * Returns `undefined` for parts no wire surface can express. Every such drop is
 * a deliberate decision recorded here, not an oversight — the `assertNever` at
 * the bottom makes a newly added SDK variant a compile error in this one file.
 *
 * Note this consumes `TextStreamPart` (the in-process stream), NOT `UIMessageChunk`
 * (the SDK's own SSE wire format). They share tag names but differ in field names:
 * `text-delta` carries `text` here and `delta` there. Building against the wrong
 * one silently emits empty text.
 */
export declare function normalize(part: TextStreamPart<ToolSet>): ProxyEvent | undefined;
