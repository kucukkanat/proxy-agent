import type { TextStreamPart, ToolSet } from 'ai'
import { assertNever, type ProxyEvent } from './event'

/**
 * Anthropic surfaces thinking signatures as a zero-length reasoning delta whose
 * signature rides in provider metadata. `ProviderMetadata` is an open
 * `Record<string, JSONObject>`, so reading a known provider's key needs a narrowing
 * view rather than an index lookup.
 */
interface AnthropicReasoningMetadata {
  readonly anthropic?: { readonly signature?: unknown }
}

const signatureOf = (part: { providerMetadata?: unknown }): string | undefined => {
  const metadata = part.providerMetadata as AnthropicReasoningMetadata | undefined
  const signature = metadata?.anthropic?.signature
  return typeof signature === 'string' ? signature : undefined
}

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
export function normalize(part: TextStreamPart<ToolSet>): ProxyEvent | undefined {
  switch (part.type) {
    case 'start':
      return { type: 'start' }
    case 'text-start':
      return { type: 'text-start', id: part.id }
    case 'text-delta':
      return { type: 'text-delta', id: part.id, text: part.text }
    case 'text-end':
      return { type: 'text-end', id: part.id }

    case 'reasoning-start':
      return { type: 'reasoning-start', id: part.id }
    case 'reasoning-delta':
      return {
        type: 'reasoning-delta',
        id: part.id,
        text: part.text,
        signature: signatureOf(part),
      }
    case 'reasoning-end':
      return { type: 'reasoning-end', id: part.id }

    // `tool-input-start.id` IS the toolCallId — the SDK's own `toUIMessageChunk`
    // maps it straight through — so fragments correlate by identity.
    case 'tool-input-start':
      return { type: 'tool-input-start', id: part.id, toolName: part.toolName }
    case 'tool-input-delta':
      return { type: 'tool-input-delta', id: part.id, delta: part.delta }
    case 'tool-input-end':
      return undefined // The subsequent `tool-call` is the real boundary.

    case 'tool-call':
      return {
        type: 'tool-call',
        id: part.toolCallId,
        toolName: part.toolName,
        input: part.input,
      }
    case 'tool-result':
      return {
        type: 'tool-result',
        id: part.toolCallId,
        toolName: part.toolName,
        output: part.output,
        isError: false,
      }
    case 'tool-error':
      return {
        type: 'tool-result',
        id: part.toolCallId,
        toolName: part.toolName,
        output: part.error,
        isError: true,
      }

    case 'finish':
      return { type: 'finish', finishReason: part.finishReason, usage: part.totalUsage }
    case 'abort':
      return { type: 'abort' }
    case 'error':
      return {
        type: 'error',
        failure: { kind: 'agent-failed', message: describeError(part.error) },
      }

    // ── Deliberately dropped ────────────────────────────────────────────────
    // Step boundaries are internal to the agent loop. A multi-step agent is
    // presented to the client as ONE assistant turn, so step framing has no
    // wire representation.
    case 'start-step':
    case 'finish-step':
      return undefined
    // Approvals and denials are a server-side policy concern with no analogue in
    // a completion API; surfacing them would invent protocol.
    case 'tool-approval-request':
    case 'tool-approval-response':
    case 'tool-output-denied':
      return undefined
    // Provider extras neither wire format carries.
    case 'source':
    case 'file':
    case 'reasoning-file':
    case 'custom':
    case 'raw':
      return undefined

    default:
      return assertNever(part, 'normalize')
  }
}

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === 'string' ? error : JSON.stringify(error)
