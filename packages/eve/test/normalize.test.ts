import { describe, expect, test } from 'bun:test'
import type { ProxyEvent } from '@agent-proxy/core'
import type { EveStreamEvent } from '../src/events'
import { normalizeEveStream } from '../src/normalize'

let counter = 0
const stamp = <T extends { type: string }>(event: T): EveStreamEvent =>
  ({ ...event, meta: { at: '2026-08-05T00:00:00Z', id: `evt_${counter++}` } }) as EveStreamEvent

async function* stream(...events: EveStreamEvent[]): AsyncIterable<EveStreamEvent> {
  for (const event of events) yield event
}

const collect = async (events: AsyncIterable<ProxyEvent>): Promise<ProxyEvent[]> => {
  const out: ProxyEvent[] = []
  for await (const event of events) out.push(event)
  return out
}

/**
 * The exact lifecycle observed from a live eve 0.30.4 agent:
 * session.started -> turn.started -> message.received -> step.started ->
 * message.appended* -> message.completed -> step.completed -> turn.completed ->
 * (session.waiting | session.completed)
 */
const liveTurn = (options: { deltas: string[]; usage?: object; terminal?: string }) =>
  stream(
    stamp({ type: 'session.started', data: { runtime: { agentId: 'spike' } } }),
    stamp({ type: 'turn.started', data: { sequence: 0, turnId: 'turn_0' } }),
    stamp({ type: 'message.received', data: { message: 'hi' } }),
    stamp({ type: 'step.started', data: { stepIndex: 0 } }),
    ...options.deltas.map((delta, i) =>
      stamp({
        type: 'message.appended',
        data: {
          messageDelta: delta,
          messageSoFar: options.deltas.slice(0, i + 1).join(''),
          stepIndex: 0,
        },
      }),
    ),
    stamp({
      type: 'message.completed',
      data: { finishReason: 'stop', message: options.deltas.join('') },
    }),
    stamp({
      type: 'step.completed',
      data: {
        finishReason: 'stop',
        ...(options.usage === undefined ? {} : { usage: options.usage }),
      },
    }),
    stamp({ type: 'turn.completed', data: { turnId: 'turn_0' } }),
    stamp({ type: options.terminal ?? 'session.waiting', data: { continuationToken: 'eve:x' } }),
  )

describe('normalizing a live eve turn', () => {
  test('text deltas become a bracketed text block', async () => {
    const events = await collect(normalizeEveStream(liveTurn({ deltas: ['Hello f', 'rom eve'] })))
    const types = events.map((e) => e.type)

    expect(types).toEqual(['start', 'text-start', 'text-delta', 'text-delta', 'text-end', 'finish'])
    const text = events
      .filter((e): e is Extract<ProxyEvent, { type: 'text-delta' }> => e.type === 'text-delta')
      .map((e) => e.text)
      .join('')
    expect(text).toBe('Hello from eve')
  })

  test('both terminal events end the turn', async () => {
    for (const terminal of ['session.waiting', 'session.completed']) {
      const events = await collect(normalizeEveStream(liveTurn({ deltas: ['x'], terminal })))
      expect(events.at(-1)?.type).toBe('finish')
    }
  })

  // Interim narration before a tool call is flushed as its own message.completed
  // with finishReason 'tool-calls', so a reader that treats it as terminal
  // truncates the turn.
  test('a turn survives multiple message.completed events', async () => {
    const events = await collect(
      normalizeEveStream(
        stream(
          stamp({ type: 'session.started', data: {} }),
          stamp({ type: 'message.appended', data: { messageDelta: 'thinking...', stepIndex: 0 } }),
          stamp({
            type: 'message.completed',
            data: { finishReason: 'tool-calls', message: 'thinking...' },
          }),
          stamp({ type: 'message.appended', data: { messageDelta: 'the answer', stepIndex: 1 } }),
          stamp({
            type: 'message.completed',
            data: { finishReason: 'stop', message: 'the answer' },
          }),
          stamp({ type: 'step.completed', data: { finishReason: 'stop' } }),
          stamp({ type: 'session.completed', data: {} }),
        ),
      ),
    )
    const text = events
      .filter((e): e is Extract<ProxyEvent, { type: 'text-delta' }> => e.type === 'text-delta')
      .map((e) => e.text)
      .join('')

    expect(text).toBe('thinking...the answer')
    expect(events.at(-1)?.type).toBe('finish')
    // Two separate blocks, each properly closed.
    expect(events.filter((e) => e.type === 'text-start')).toHaveLength(2)
    expect(events.filter((e) => e.type === 'text-end')).toHaveLength(2)
  })
})

describe('usage', () => {
  test('is summed across steps, since eve has no turn-level aggregate', async () => {
    const events = await collect(
      normalizeEveStream(
        stream(
          stamp({ type: 'session.started', data: {} }),
          stamp({
            type: 'step.completed',
            data: { finishReason: 'tool-calls', usage: { inputTokens: 100, outputTokens: 10 } },
          }),
          stamp({
            type: 'step.completed',
            data: { finishReason: 'stop', usage: { inputTokens: 150, outputTokens: 20 } },
          }),
          stamp({ type: 'session.completed', data: {} }),
        ),
      ),
    )
    const finish = events.at(-1)
    expect(finish?.type).toBe('finish')
    if (finish?.type !== 'finish') throw new Error('expected finish')

    expect(finish.usage.inputTokens).toBe(250)
    expect(finish.usage.outputTokens).toBe(30)
  })

  // Verified live: eve reports inputTokens INCLUDING cache reads, so the
  // uncached figure is derived by subtraction — matching what the Anthropic
  // surface needs, without double-subtracting.
  test('inputTokens includes cache reads, and noCacheTokens is derived', async () => {
    const events = await collect(
      normalizeEveStream(
        stream(
          stamp({ type: 'session.started', data: {} }),
          stamp({
            type: 'step.completed',
            data: {
              finishReason: 'stop',
              usage: { inputTokens: 100, outputTokens: 7, cacheReadTokens: 40 },
            },
          }),
          stamp({ type: 'session.completed', data: {} }),
        ),
      ),
    )
    const finish = events.at(-1)
    if (finish?.type !== 'finish') throw new Error('expected finish')

    expect(finish.usage.inputTokens).toBe(100)
    expect(finish.usage.inputTokenDetails.cacheReadTokens).toBe(40)
    expect(finish.usage.inputTokenDetails.noCacheTokens).toBe(60)
  })

  test('absent usage stays undefined rather than becoming a fabricated zero', async () => {
    const events = await collect(normalizeEveStream(liveTurn({ deltas: ['x'] })))
    const finish = events.at(-1)
    if (finish?.type !== 'finish') throw new Error('expected finish')
    expect(finish.usage.inputTokens).toBeUndefined()
  })
})

describe('failures', () => {
  test('a failed turn becomes an error, never a clean finish', async () => {
    const events = await collect(
      normalizeEveStream(
        stream(
          stamp({ type: 'session.started', data: {} }),
          stamp({ type: 'turn.failed', data: { error: 'the model exploded' } }),
          stamp({ type: 'session.failed', data: { error: 'the model exploded' } }),
        ),
      ),
    )
    const last = events.at(-1)
    expect(last?.type).toBe('error')
    if (last?.type !== 'error') throw new Error('expected error')
    expect(last.failure.kind).toBe('agent-failed')
  })

  test('a stream that stops before any boundary is an error', async () => {
    const events = await collect(
      normalizeEveStream(
        stream(
          stamp({ type: 'session.started', data: {} }),
          stamp({ type: 'message.appended', data: { messageDelta: 'partial', stepIndex: 0 } }),
        ),
      ),
    )
    expect(events.at(-1)?.type).toBe('error')
  })

  // A parked session waits seconds to days; a completion API cannot express
  // that, so it fails loudly rather than hanging the caller's socket.
  test('input.requested fails rather than parking', async () => {
    const events = await collect(
      normalizeEveStream(
        stream(
          stamp({ type: 'session.started', data: {} }),
          stamp({ type: 'input.requested', data: {} }),
          stamp({ type: 'session.waiting', data: { continuationToken: 'eve:x' } }),
        ),
      ),
    )
    const last = events.at(-1)
    if (last?.type !== 'error') throw new Error('expected error')
    expect(last.failure).toMatchObject({ kind: 'agent-failed' })
    expect(JSON.stringify(last.failure)).toContain('requestInput')
  })

  test('authorization.required surfaces the challenge URL', async () => {
    const events = await collect(
      normalizeEveStream(
        stream(
          stamp({ type: 'session.started', data: {} }),
          stamp({
            type: 'authorization.required',
            data: { connection: 'github', url: 'https://example.test/auth' },
          }),
          stamp({ type: 'session.waiting', data: { continuationToken: 'eve:x' } }),
        ),
      ),
    )
    const last = events.at(-1)
    if (last?.type !== 'error') throw new Error('expected error')
    expect(JSON.stringify(last.failure)).toContain('https://example.test/auth')
  })
})

describe('duplicate and unmodelled events', () => {
  test('events repeated under the same meta.id are ignored', async () => {
    const duplicate = stamp({
      type: 'message.appended',
      data: { messageDelta: 'once', stepIndex: 0 },
    })
    const events = await collect(
      normalizeEveStream(
        stream(
          stamp({ type: 'session.started', data: {} }),
          duplicate,
          duplicate, // a reconnect replaying the same event
          stamp({ type: 'session.completed', data: {} }),
        ),
      ),
    )
    expect(events.filter((e) => e.type === 'text-delta')).toHaveLength(1)
  })

  test('unknown event types are ignored rather than crashing', async () => {
    const events = await collect(
      normalizeEveStream(
        stream(
          stamp({ type: 'session.started', data: {} }),
          stamp({ type: 'some.future.event.in.a.later.eve', data: { anything: true } }),
          stamp({ type: 'session.completed', data: {} }),
        ),
      ),
    )
    expect(events.at(-1)?.type).toBe('finish')
  })

  test('reasoning is emitted unsigned, and reported once', async () => {
    let warned = 0
    const events = await collect(
      normalizeEveStream(
        stream(
          stamp({ type: 'session.started', data: {} }),
          stamp({ type: 'reasoning.appended', data: { reasoningDelta: 'hmm' } }),
          stamp({ type: 'reasoning.appended', data: { reasoningDelta: ' ok' } }),
          stamp({ type: 'reasoning.completed', data: {} }),
          stamp({ type: 'session.completed', data: {} }),
        ),
        { onUnsignedReasoning: () => warned++ },
      ),
    )
    const reasoning = events.filter(
      (e): e is Extract<ProxyEvent, { type: 'reasoning-delta' }> => e.type === 'reasoning-delta',
    )

    expect(reasoning).toHaveLength(2)
    // eve carries no Anthropic signature, so the surface's signed-only policy
    // drops these — eve agents cannot produce Claude-Code-grade thinking.
    expect(reasoning.every((e) => e.signature === undefined)).toBe(true)
    expect(warned).toBe(1)
  })
})

describe('registering an eve source in the proxy', () => {
  test('client tool mode is rejected at construction with a clear reason', async () => {
    const { createAgentProxy } = await import('../../core/src/index')
    const { fromEveHttp } = await import('../src/index')

    expect(() =>
      createAgentProxy({
        agents: {
          researcher: { agent: fromEveHttp({ baseUrl: 'http://127.0.0.1:1' }), toolMode: 'client' },
        },
        authorize: 'public',
      }),
    ).toThrow(/cannot accept caller-supplied tools/)
  })

  test('server tool mode registers cleanly', async () => {
    const { createAgentProxy } = await import('../../core/src/index')
    const { fromEveHttp } = await import('../src/index')

    expect(() =>
      createAgentProxy({
        agents: {
          researcher: { agent: fromEveHttp({ baseUrl: 'http://127.0.0.1:1' }), toolMode: 'server' },
        },
        authorize: 'public',
      }),
    ).not.toThrow()
  })

  test('an unreachable eve server is a typed failure, not a hang', async () => {
    const { createAgentProxy } = await import('../../core/src/index')
    const { fromEveHttp } = await import('../src/index')

    const proxy = createAgentProxy({
      agents: {
        researcher: {
          agent: fromEveHttp({ baseUrl: 'http://127.0.0.1:1' }),
          toolMode: 'server',
        },
      },
      authorize: 'public',
    })
    const server = Bun.serve({ port: 0, fetch: proxy, idleTimeout: 0 })
    try {
      const response = await fetch(`${server.url.origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'researcher', messages: [{ role: 'user', content: 'hi' }] }),
      })
      const body = (await response.json()) as { error?: { message: string } }

      expect(response.status).toBeGreaterThanOrEqual(400)
      expect(body.error?.message).toContain('Could not reach the eve server')
    } finally {
      server.stop(true)
    }
  })
})
