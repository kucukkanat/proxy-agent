import type { AgentSource, ProxyEvent, RequestContext } from '@agent-proxy/core'
import type { ModelMessage } from 'ai'
import type { EveStreamEvent } from './events'
import { normalizeEveStream } from './normalize'

export interface EveHttpOptions {
  /** Base URL of a running eve server, e.g. `http://127.0.0.1:2000`. */
  readonly baseUrl: string
  /**
   * Sent as `Authorization: Bearer` on both the create and stream calls.
   *
   * Explicitly `| undefined` so `token: process.env.EVE_TOKEN` type-checks under
   * `exactOptionalPropertyTypes` — the shape callers actually write.
   */
  readonly token?: string | undefined
  /**
   * `'task'` must finish within the invocation and never parks for input, which
   * is the only coherent choice behind a completion API.
   *
   * @default 'task'
   */
  readonly mode?: 'task' | 'conversation' | undefined
  readonly fetch?: typeof globalThis.fetch | undefined
}

/** eve's create route accepts one message, so the transcript is flattened into it. */
const flatten = (
  instructions: readonly ModelMessage[],
  messages: readonly ModelMessage[],
): { message: string; clientContext: string[] } => {
  const textOf = (message: ModelMessage): string => {
    if (typeof message.content === 'string') return message.content
    if (!Array.isArray(message.content)) return ''
    return message.content
      .map((part) => ('text' in part && typeof part.text === 'string' ? part.text : ''))
      .join('')
  }

  const latest = messages.at(-1)
  const earlier = messages.slice(0, -1)

  return {
    message: latest === undefined ? '' : textOf(latest),
    // eve appends clientContext as user-role history — NOT as a system prompt.
    // An incoming system prompt is therefore demoted, because eve's real
    // instructions are compiled from `agent/instructions.md` at build time.
    clientContext: [
      ...instructions.map((m) => `[system] ${textOf(m)}`),
      ...earlier.map((m) => `[${m.role}] ${textOf(m)}`),
    ].filter((line) => line.length > 0),
  }
}

async function* readNdjson(body: ReadableStream<Uint8Array>): AsyncIterable<EveStreamEvent> {
  const decoded = (body as ReadableStream<BufferSource>).pipeThrough(new TextDecoderStream())
  const reader = decoded.getReader()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += value
      // eve's wire format is newline-delimited JSON, not SSE.
      let newline = buffer.indexOf('\n')
      while (newline !== -1) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line.length > 0) yield JSON.parse(line) as EveStreamEvent
        newline = buffer.indexOf('\n')
      }
    }
    const rest = buffer.trim()
    if (rest.length > 0) yield JSON.parse(rest) as EveStreamEvent
  } finally {
    reader.releaseLock()
  }
}

/**
 * Drives a remote eve agent over its HTTP API.
 *
 * **Every request forks a fresh eve session.** The raw `POST /eve/v1/session`
 * route creates unconditionally — verified against eve 0.30.4, a continuation
 * token supplied there still produced a new session id — so multi-turn
 * continuity is a channel-only capability. That is not a correctness problem,
 * since OpenAI and Anthropic clients resend the whole transcript anyway; it just
 * costs a re-read of the history each turn.
 *
 * eve agents are `toolMode: 'server'` only: `SendPayload` has no `tools` field,
 * so a caller's tools can never reach one.
 */
export const fromEveHttp = (options: EveHttpOptions): AgentSource => {
  const doFetch = options.fetch ?? globalThis.fetch
  const base = options.baseUrl.replace(/\/$/, '')
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...(options.token === undefined ? {} : { authorization: `Bearer ${options.token}` }),
  }

  return {
    kind: 'eve-http',
    async *run(context: RequestContext): AsyncIterable<ProxyEvent> {
      const { message, clientContext } = flatten(context.instructions, context.messages)

      let sessionId: string
      try {
        const created = await doFetch(`${base}/eve/v1/session`, {
          method: 'POST',
          headers,
          signal: context.signal,
          body: JSON.stringify({
            message,
            ...(clientContext.length === 0 ? {} : { clientContext }),
            // Settable only on this raw route — the typed client omits both, so
            // going through it would leave HITL on with no way to disable it.
            mode: options.mode ?? 'task',
            capabilities: { requestInput: false },
          }),
        })
        if (!created.ok) {
          yield failed(`eve session create failed with ${created.status}: ${await created.text()}`)
          return
        }
        sessionId = ((await created.json()) as { sessionId: string }).sessionId
      } catch (error) {
        yield failed(`Could not reach the eve server at ${base}: ${describe(error)}`)
        return
      }

      const stream = await doFetch(`${base}/eve/v1/session/${sessionId}/stream`, {
        headers,
        signal: context.signal,
      })
      if (!stream.ok || stream.body === null) {
        yield failed(`eve event stream failed with ${stream.status}.`)
        return
      }

      yield* normalizeEveStream(readNdjson(stream.body))
    },
  }
}

const failed = (message: string): ProxyEvent => ({
  type: 'error',
  failure: { kind: 'agent-failed', message },
})

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)
