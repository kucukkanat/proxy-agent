import { describe, expect, test } from 'bun:test'
import { jsonSchema, ToolLoopAgent, tool } from 'ai'
import OpenAI from 'openai'
import { type ScriptedStep, scriptedModel } from '../../testkit/src/index'
import { createAgentProxy } from '../src/index'
import type { AgentProxy } from '../src/types'

const serve = (proxy: AgentProxy) => {
  const server = Bun.serve({ port: 0, fetch: proxy, idleTimeout: 0 })
  return { origin: server.url.origin, stop: () => server.stop(true) }
}

/** Boots a proxy over a scripted agent and returns a real OpenAI client pointed at it. */
const withAgent = (steps: readonly ScriptedStep[]) => {
  const proxy = createAgentProxy({
    agents: {
      coder: {
        agent: new ToolLoopAgent({ model: scriptedModel({ steps }), allowSystemInMessages: true }),
        toolMode: 'server',
      },
    },
    authorize: 'public',
  })
  const server = serve(proxy)
  const client = new OpenAI({ apiKey: 'test', baseURL: `${server.origin}/v1` })
  return { ...server, client }
}

describe('streaming through the real openai SDK', () => {
  test('the SDK reassembles streamed text', async () => {
    const { client, stop } = withAgent([
      { parts: [{ type: 'text', text: 'hello world', chunks: 4 }] },
    ])
    try {
      const stream = await client.chat.completions.create({
        model: 'coder',
        messages: [{ role: 'user', content: 'hi' }],
        stream: true,
      })

      let text = ''
      let finishReason: string | null = null
      for await (const chunk of stream) {
        text += chunk.choices[0]?.delta?.content ?? ''
        finishReason = chunk.choices[0]?.finish_reason ?? finishReason
      }

      expect(text).toBe('hello world')
      expect(finishReason).toBe('stop')
    } finally {
      stop()
    }
  })

  // Every OpenAI client puts the system prompt at messages[0], while the SDK's
  // `allowSystemInMessages` defaults to false. Untreated this rejects nearly
  // every real request, so it gets its own test.
  test('a system message at messages[0] reaches the agent', async () => {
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
      const client = new OpenAI({ apiKey: 'test', baseURL: `${origin}/v1` })
      const stream = await client.chat.completions.create({
        model: 'coder',
        messages: [
          { role: 'system', content: 'You are terse.' },
          { role: 'user', content: 'hi' },
        ],
        stream: true,
      })
      let text = ''
      for await (const chunk of stream) text += chunk.choices[0]?.delta?.content ?? ''

      expect(text).toBe('ok')
      // And it genuinely arrived — not silently dropped on the way in.
      const prompt = model.calls[0]?.prompt ?? []
      expect(prompt.some((m) => m.role === 'system')).toBe(true)
    } finally {
      stop()
    }
  })

  test('an agent that rejects system messages fails with an actionable error', async () => {
    // A plain ToolLoopAgent, i.e. allowSystemInMessages defaults to false.
    const proxy = createAgentProxy({
      agents: {
        coder: {
          agent: new ToolLoopAgent({
            model: scriptedModel({ steps: [{ parts: [{ type: 'text', text: 'ok' }] }] }),
          }),
          toolMode: 'server',
        },
      },
      authorize: 'public',
    })
    const { origin, stop } = serve(proxy)
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          stream: true,
          messages: [
            { role: 'system', content: 'be terse' },
            { role: 'user', content: 'hi' },
          ],
        }),
      })
      const body = await response.text()
      // The guardrail that replaced the removed `proxyAgent` constructor: the
      // proxy names the exact fix rather than passing the SDK's message through.
      expect(body).toContain('rejects system messages')
      expect(body).toContain('allowSystemInMessages: true')
    } finally {
      stop()
    }
  })

  test('usage is emitted only when asked, in a choices:[] chunk before [DONE]', async () => {
    const { client, stop } = withAgent([
      { parts: [{ type: 'text', text: 'hi' }], usage: { inputTokens: 7, outputTokens: 3 } },
    ])
    try {
      const stream = await client.chat.completions.create({
        model: 'coder',
        messages: [{ role: 'user', content: 'hi' }],
        stream: true,
        stream_options: { include_usage: true },
      })
      const usageChunks = []
      for await (const chunk of stream) if (chunk.usage) usageChunks.push(chunk)

      expect(usageChunks).toHaveLength(1)
      expect(usageChunks[0]?.choices).toEqual([])
      expect(usageChunks[0]?.usage?.prompt_tokens).toBe(7)
      expect(usageChunks[0]?.usage?.completion_tokens).toBe(3)
    } finally {
      stop()
    }
  })
})

describe('byte-level wire conformance', () => {
  const raw = async (steps: readonly ScriptedStep[], body: Record<string, unknown> = {}) => {
    const { origin, stop } = withAgent(steps)
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          stream: true,
          messages: [{ role: 'user', content: 'hi' }],
          ...body,
        }),
      })
      return { text: await response.text(), response }
    } finally {
      stop()
    }
  }

  test('frames are bare `data:` with no event names, ending in [DONE]', async () => {
    const { text, response } = await raw([{ parts: [{ type: 'text', text: 'ab', chunks: 2 }] }])

    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8')
    expect(text).not.toContain('event:')
    expect(text.endsWith('data: [DONE]\n\n')).toBe(true)
    // Frames are separated by a blank line.
    expect(text.split('\n\n').filter((f) => f.length > 0).length).toBeGreaterThan(3)
  })

  test('the first chunk opens the message with the assistant role', async () => {
    const { text } = await raw([{ parts: [{ type: 'text', text: 'x' }] }])
    const first = JSON.parse(text.split('\n\n')[0]?.replace('data: ', '') ?? '{}') as {
      object: string
      choices: { delta: { role?: string }; finish_reason: null; logprobs: null }[]
    }

    expect(first.object).toBe('chat.completion.chunk')
    expect(first.choices[0]?.delta.role).toBe('assistant')
    // Nullable-but-required fields must be present as explicit null, never omitted.
    expect(first.choices[0]).toHaveProperty('logprobs', null)
    expect(first.choices[0]).toHaveProperty('finish_reason', null)
  })

  test('created is epoch seconds', async () => {
    const { text } = await raw([{ parts: [{ type: 'text', text: 'x' }] }])
    const first = JSON.parse(text.split('\n\n')[0]?.replace('data: ', '') ?? '{}') as {
      created: number
    }
    expect(first.created).toBeGreaterThan(1_700_000_000)
    expect(first.created).toBeLessThan(Date.now() / 1000 + 60)
  })

  test('no usage chunk unless include_usage was requested', async () => {
    const { text } = await raw([
      { parts: [{ type: 'text', text: 'x' }], usage: { inputTokens: 1, outputTokens: 1 } },
    ])
    expect(text).not.toContain('"usage"')
  })

  // Emitting [DONE] after an error sets `done = true` in the SDK's SSE loop,
  // making it skip the error entirely and report a clean empty response.
  test('an error frame is NOT followed by [DONE]', async () => {
    // A one-step script whose tool has an executor: the agent runs the tool, then
    // asks for a second step that does not exist. That is a real mid-stream failure.
    const model = scriptedModel({
      steps: [{ parts: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'ping', input: {} }] }],
    })
    const proxy = createAgentProxy({
      agents: {
        coder: {
          agent: new ToolLoopAgent({
            allowSystemInMessages: true,
            model,
            tools: {
              ping: tool({
                inputSchema: jsonSchema<Record<string, never>>({ type: 'object' }),
                execute: () => 'pong',
              }),
            },
          }),
          toolMode: 'server',
        },
      },
      authorize: 'public',
    })
    const { origin, stop } = serve(proxy)
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          stream: true,
          messages: [{ role: 'user', content: 'hi' }],
        }),
      })
      const text = await response.text()

      expect(text).toContain('"error"')
      expect(text).toContain('exhausted after 1 step')
      expect(text).not.toContain('[DONE]')
    } finally {
      stop()
    }
  })
})
