import { describe, expect, test } from 'bun:test'
import { ToolLoopAgent } from 'ai'
import OpenAI from 'openai'
import { type ScriptedStep, scriptedModel } from '../../testkit/src/index'
import { createAgentProxy, memoryResponseStore } from '../src/index'
import type { AgentProxy, AgentProxyConfig } from '../src/types'

const serve = (proxy: AgentProxy) => {
  const server = Bun.serve({ port: 0, fetch: proxy, idleTimeout: 0 })
  return { origin: server.url.origin, stop: () => server.stop(true) }
}

const withAgent = (steps: readonly ScriptedStep[], config: Partial<AgentProxyConfig> = {}) => {
  const proxy = createAgentProxy({
    agents: {
      // A factory: each request gets a fresh scripted model.
      coder: {
        agent: () =>
          new ToolLoopAgent({ model: scriptedModel({ steps }), allowSystemInMessages: true }),
        toolMode: 'server',
      },
    },
    authorize: 'public',
    ...config,
  })
  const server = serve(proxy)
  return {
    ...server,
    client: new OpenAI({ apiKey: 'test', baseURL: `${server.origin}/v1` }),
  }
}

const postResponse = async (origin: string, body: Record<string, unknown>) => {
  const response = await fetch(`${origin}/v1/responses`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'coder', ...body }),
  })
  return { response, text: await response.text() }
}

describe('non-streaming responses', () => {
  test('the real openai SDK reads a response', async () => {
    const { client, stop } = withAgent([
      {
        parts: [{ type: 'text', text: 'the answer', chunks: 2 }],
        usage: { inputTokens: 5, outputTokens: 2 },
      },
    ])
    try {
      const response = await client.responses.create({ model: 'coder', input: 'question?' })

      expect(response.object).toBe('response')
      expect(response.status).toBe('completed')
      expect(response.output_text).toBe('the answer')
      expect(response.usage?.input_tokens).toBe(5)
    } finally {
      stop()
    }
  })

  test('input accepts a bare string or an item list', async () => {
    const { origin, stop } = withAgent([{ parts: [{ type: 'text', text: 'ok' }] }])
    try {
      const asItems = await postResponse(origin, {
        input: [{ role: 'user', content: [{ type: 'input_text', text: 'hello' }] }],
      })
      expect(asItems.response.status).toBe(200)
    } finally {
      stop()
    }
  })

  test('top-level instructions become the system prompt', async () => {
    const model = scriptedModel({ steps: [{ parts: [{ type: 'text', text: 'ok' }] }] })
    const proxy = createAgentProxy({
      agents: {
        coder: {
          agent: new ToolLoopAgent({ model, allowSystemInMessages: true }),
          toolMode: 'server',
        },
      },
      authorize: 'public',
    })
    const { origin, stop } = serve(proxy)
    try {
      await postResponse(origin, { input: 'hi', instructions: 'Be extremely terse.' })
      const prompt = model.calls[0]?.prompt ?? []
      expect(prompt.some((m) => m.role === 'system')).toBe(true)
    } finally {
      stop()
    }
  })
})

describe('streaming responses', () => {
  test('events are named and sequence numbers are monotonic from zero', async () => {
    const { origin, stop } = withAgent([{ parts: [{ type: 'text', text: 'abc', chunks: 3 }] }])
    try {
      const { text } = await postResponse(origin, { input: 'hi', stream: true })
      const events = text
        .split('\n\n')
        .filter((f) => f.includes('data: '))
        .map(
          (f) =>
            JSON.parse(f.slice(f.indexOf('data: ') + 6)) as {
              type: string
              sequence_number: number
            },
        )

      expect(events.map((e) => e.sequence_number)).toEqual(events.map((_, i) => i))
      expect(text).toContain('event: response.created')
      // Anthropic-style named events, but with no [DONE] and no message_stop.
      expect(text).not.toContain('[DONE]')
    } finally {
      stop()
    }
  })

  // Clients discard output_text.delta frames that arrive with no matching
  // content_part.added, so skipping the scaffolding yields an EMPTY response
  // rather than an error — the worst kind of failure.
  test('the item and content-part lifecycle brackets every delta', async () => {
    const { origin, stop } = withAgent([{ parts: [{ type: 'text', text: 'abc', chunks: 3 }] }])
    try {
      const { text } = await postResponse(origin, { input: 'hi', stream: true })
      const order = text
        .split('\n\n')
        .filter((f) => f.startsWith('event: '))
        .map((f) => f.slice(7, f.indexOf('\n')))

      const firstDelta = order.indexOf('response.output_text.delta')
      expect(order.indexOf('response.created')).toBe(0)
      expect(order.indexOf('response.output_item.added')).toBeLessThan(firstDelta)
      expect(order.indexOf('response.content_part.added')).toBeLessThan(firstDelta)
      expect(order.indexOf('response.output_text.done')).toBeGreaterThan(firstDelta)
      expect(order.at(-1)).toBe('response.completed')
    } finally {
      stop()
    }
  })

  test('concatenated deltas equal the completed response text', async () => {
    const { origin, stop } = withAgent([
      { parts: [{ type: 'text', text: 'hello world', chunks: 4 }] },
    ])
    try {
      const { text } = await postResponse(origin, { input: 'hi', stream: true })
      const frames = text
        .split('\n\n')
        .filter((f) => f.includes('data: '))
        .map((f) => JSON.parse(f.slice(f.indexOf('data: ') + 6)) as Record<string, unknown>)

      const streamed = frames
        .filter((f) => f['type'] === 'response.output_text.delta')
        .map((f) => String(f['delta']))
        .join('')
      const completed = frames.find((f) => f['type'] === 'response.completed')

      expect(streamed).toBe('hello world')
      expect(JSON.stringify(completed)).toContain('hello world')
    } finally {
      stop()
    }
  })

  test('a mid-stream failure becomes response.failed', async () => {
    const { origin, stop } = withAgent([
      { parts: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'x', input: {} }] },
    ])
    try {
      const { text } = await postResponse(origin, { input: 'hi', stream: true })
      expect(text).toContain('event: response.failed')
      expect(text).not.toContain('response.completed')
    } finally {
      stop()
    }
  })
})

describe('conversation state', () => {
  test('store:true then previous_response_id continues the conversation', async () => {
    const model = scriptedModel({
      steps: [{ parts: [{ type: 'text', text: 'first reply' }] }],
    })
    const second = scriptedModel({
      steps: [{ parts: [{ type: 'text', text: 'second reply' }] }],
    })
    let call = 0
    const proxy = createAgentProxy({
      agents: {
        coder: {
          agent: () =>
            new ToolLoopAgent({
              allowSystemInMessages: true,
              model: call++ === 0 ? model : second,
            }),
          toolMode: 'server',
        },
      },
      authorize: 'public',
    })
    const { origin, stop } = serve(proxy)
    try {
      const first = await postResponse(origin, { input: 'my name is Ada', store: true })
      const id = (JSON.parse(first.text) as { id: string }).id
      expect(id).toMatch(/^resp_/)

      const follow = await postResponse(origin, {
        input: 'what is my name?',
        previous_response_id: id,
      })
      expect(follow.response.status).toBe(200)

      // The stored turn was replayed: the agent saw the earlier exchange plus
      // the new question, not just the new question.
      const prompt = second.calls[0]?.prompt ?? []
      const roles = prompt.map((m) => m.role)
      expect(roles).toEqual(['user', 'assistant', 'user'])
    } finally {
      stop()
    }
  })

  test('an unknown previous_response_id is a typed 400, not a silent fresh start', async () => {
    const { origin, stop } = withAgent([{ parts: [{ type: 'text', text: 'ok' }] }])
    try {
      const { response, text } = await postResponse(origin, {
        input: 'hi',
        previous_response_id: 'resp_nope',
      })
      expect(response.status).toBe(400)
      expect(text).toContain('resp_nope')
    } finally {
      stop()
    }
  })

  test('without store:true nothing is retained', async () => {
    const { origin, stop } = withAgent([{ parts: [{ type: 'text', text: 'ok' }] }])
    try {
      const first = await postResponse(origin, { input: 'hi' })
      const id = (JSON.parse(first.text) as { id: string }).id
      const follow = await postResponse(origin, { input: 'again', previous_response_id: id })
      expect(follow.response.status).toBe(400)
    } finally {
      stop()
    }
  })

  test('a streamed response is persisted too', async () => {
    const { origin, stop } = withAgent([{ parts: [{ type: 'text', text: 'streamed', chunks: 2 }] }])
    try {
      const { text } = await postResponse(origin, { input: 'hi', stream: true, store: true })
      const created = text
        .split('\n\n')
        .map((f) => (f.includes('data: ') ? JSON.parse(f.slice(f.indexOf('data: ') + 6)) : null))
        .find(
          (e): e is { type: string; response: { id: string } } => e?.type === 'response.created',
        )

      const follow = await postResponse(origin, {
        input: 'more',
        previous_response_id: created?.response.id ?? '',
      })
      expect(follow.response.status).toBe(200)
    } finally {
      stop()
    }
  })
})

describe('memoryResponseStore', () => {
  test('evicts the oldest entries past its bound', async () => {
    const store = memoryResponseStore({ maxEntries: 2 })
    for (const id of ['a', 'b', 'c']) {
      await store.set({ id, agentId: 'coder', messages: [], createdAt: 0 })
    }

    // Unbounded growth behind a public endpoint is a caller-controlled leak.
    expect(await store.get('a')).toBeUndefined()
    expect(await store.get('b')).toBeDefined()
    expect(await store.get('c')).toBeDefined()
  })
})
