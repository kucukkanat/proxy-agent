import { describe, expect, test } from 'bun:test'
import { ToolLoopAgent } from 'ai'
import fc from 'fast-check'
import OpenAI from 'openai'
import { type ScriptedPart, type ScriptedStep, scriptedModel } from '../../testkit/src/index'
import { createAgentProxy } from '../src/index'
import type { AgentProxy } from '../src/types'

const serve = (proxy: AgentProxy) => {
  const server = Bun.serve({ port: 0, fetch: proxy, idleTimeout: 0 })
  return { origin: server.url.origin, stop: () => server.stop(true) }
}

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
  return {
    ...server,
    client: new OpenAI({ apiKey: 'test', baseURL: `${server.origin}/v1` }),
  }
}

describe('non-streaming completions', () => {
  test('the real openai SDK reads a complete completion', async () => {
    const { client, stop } = withAgent([
      {
        parts: [{ type: 'text', text: 'hello world', chunks: 3 }],
        usage: { inputTokens: 9, outputTokens: 4 },
      },
    ])
    try {
      const completion = await client.chat.completions.create({
        model: 'coder',
        messages: [{ role: 'user', content: 'hi' }],
      })

      expect(completion.object).toBe('chat.completion')
      expect(completion.choices[0]?.message.content).toBe('hello world')
      expect(completion.choices[0]?.finish_reason).toBe('stop')
      expect(completion.usage?.prompt_tokens).toBe(9)
      expect(completion.usage?.completion_tokens).toBe(4)
      expect(completion.usage?.total_tokens).toBe(13)
    } finally {
      stop()
    }
  })

  test('nullable-but-required fields are explicit nulls, never omitted', async () => {
    const { origin, stop } = withAgent([{ parts: [{ type: 'text', text: 'x' }] }])
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'coder', messages: [{ role: 'user', content: 'hi' }] }),
      })
      const body = (await response.json()) as {
        choices: { message: Record<string, unknown>; logprobs: unknown }[]
      }
      const choice = body.choices[0]

      expect(choice).toHaveProperty('logprobs', null)
      expect(choice?.message).toHaveProperty('refusal', null)
      expect(choice?.message).toHaveProperty('content')
    } finally {
      stop()
    }
  })

  test('a genuinely empty but successful run is a 200 with empty content', async () => {
    const { origin, stop } = withAgent([{ parts: [] }])
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'coder', messages: [{ role: 'user', content: 'hi' }] }),
      })
      const body = (await response.json()) as {
        choices: { finish_reason: string; message: { content: string | null } }[]
      }
      expect(response.status).toBe(200)
      expect(body.choices[0]?.finish_reason).toBe('stop')
      expect(body.choices[0]?.message.content).toBe('')
    } finally {
      stop()
    }
  })

  // The silent-failure mode this guards against: returning 200 with empty
  // content and finish_reason "stop" for a run that actually blew up.
  test('a failed run is an error response, NOT a 200 with empty content', async () => {
    const { origin, stop } = withAgent([
      // A tool call the agent will execute, then ask for a second step that the
      // script does not have — a real mid-run failure.
      { parts: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'missing', input: {} }] },
    ])
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'coder', messages: [{ role: 'user', content: 'hi' }] }),
      })
      const body = (await response.json()) as {
        error?: { message: string }
        choices?: unknown[]
      }

      expect(response.status).toBeGreaterThanOrEqual(400)
      expect(body.choices).toBeUndefined()
      expect(body.error?.message).toBeDefined()
    } finally {
      stop()
    }
  })
})

/**
 * Stream/non-stream parity.
 *
 * Both paths render from the same canonical events — streaming incrementally,
 * non-streaming via `fold`. Concatenating the streamed deltas must therefore
 * reproduce the collected body exactly, for any fragmentation the model chooses.
 */
describe('stream and non-stream agree', () => {
  const textParts = fc
    .array(fc.string({ minLength: 1, maxLength: 20 }), { minLength: 1, maxLength: 4 })
    .map((texts): readonly ScriptedPart[] =>
      texts.map((text, i) => ({ type: 'text', text, chunks: (i % 3) + 1 })),
    )

  test('concatenated deltas equal the collected content', async () => {
    await fc.assert(
      fc.asyncProperty(textParts, async (parts) => {
        const expected = parts.map((p) => (p.type === 'text' ? p.text : '')).join('')

        const streamed = withAgent([{ parts }])
        let fromStream = ''
        try {
          const stream = await streamed.client.chat.completions.create({
            model: 'coder',
            messages: [{ role: 'user', content: 'hi' }],
            stream: true,
          })
          for await (const chunk of stream) fromStream += chunk.choices[0]?.delta?.content ?? ''
        } finally {
          streamed.stop()
        }

        const collected = withAgent([{ parts }])
        let fromBody: string | null = ''
        try {
          const completion = await collected.client.chat.completions.create({
            model: 'coder',
            messages: [{ role: 'user', content: 'hi' }],
          })
          fromBody = completion.choices[0]?.message.content ?? ''
        } finally {
          collected.stop()
        }

        expect(fromStream).toBe(expected)
        expect(fromBody).toBe(expected)
      }),
      { numRuns: 15 },
    )
  })
})
