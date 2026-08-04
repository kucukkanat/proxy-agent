import { describe, expect, test } from 'bun:test'
import Anthropic from '@anthropic-ai/sdk'
import { ToolLoopAgent } from 'ai'
import fc from 'fast-check'
import { type ScriptedStep, scriptedModel } from '../../testkit/src/index'
import { createAgentProxy } from '../src/index'
import type { AgentProxy } from '../src/types'

const serve = (proxy: AgentProxy) => {
  const server = Bun.serve({ port: 0, fetch: proxy, idleTimeout: 0 })
  return { origin: server.url.origin, stop: () => server.stop(true) }
}

const withAgent = (steps: readonly ScriptedStep[]) => {
  const model = scriptedModel({ steps })
  const proxy = createAgentProxy({
    agents: {
      coder: {
        agent: new ToolLoopAgent({ model, allowSystemInMessages: true }),
        toolMode: 'server',
      },
    },
    authorize: 'public',
  })
  const server = serve(proxy)
  return {
    ...server,
    model,
    client: new Anthropic({ apiKey: 'test', baseURL: server.origin }),
  }
}

const post = async (origin: string, body: Record<string, unknown>) => {
  const response = await fetch(`${origin}/v1/messages?beta=true`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: 'coder', max_tokens: 100, ...body }),
  })
  return { response, text: await response.text() }
}

describe('the real @anthropic-ai/sdk', () => {
  test('reads a non-streaming message', async () => {
    const { client, stop } = withAgent([
      {
        parts: [{ type: 'text', text: 'hello there' }],
        usage: { inputTokens: 12, outputTokens: 3 },
      },
    ])
    try {
      const message = await client.messages.create({
        model: 'coder',
        max_tokens: 100,
        messages: [{ role: 'user', content: 'hi' }],
      })

      expect(message.type).toBe('message')
      expect(message.role).toBe('assistant')
      expect(message.id).toMatch(/^msg_/)
      expect(message.stop_reason).toBe('end_turn')
      // `citations` is nullable but required on a response text block.
      expect(message.content[0]).toEqual({ type: 'text', text: 'hello there', citations: null })
      expect(message.usage.output_tokens).toBe(3)
    } finally {
      stop()
    }
  })

  test('accumulates a stream into a final message', async () => {
    const { client, stop } = withAgent([
      { parts: [{ type: 'text', text: 'streamed reply', chunks: 4 }] },
    ])
    try {
      const stream = client.messages.stream({
        model: 'coder',
        max_tokens: 100,
        messages: [{ role: 'user', content: 'hi' }],
      })
      const message = await stream.finalMessage()

      // Asserted field-by-field rather than by deep equality: the SDK's stream
      // accumulator decorates blocks with its own `parsed_output`, which is not
      // a wire field and must not be sent by the server.
      const block = message.content[0]
      expect(block?.type).toBe('text')
      expect(block && 'text' in block ? block.text : undefined).toBe('streamed reply')
      expect(block && 'citations' in block ? block.citations : undefined).toBeNull()
      expect(message.stop_reason).toBe('end_turn')
    } finally {
      stop()
    }
  })

  test('surfaces a tool call as a tool_use block with stop_reason tool_use', async () => {
    const model = scriptedModel({
      steps: [
        {
          parts: [
            {
              type: 'tool-call',
              toolCallId: 'toolu_1',
              toolName: 'read_file',
              input: { path: 'a.ts' },
              chunks: 3,
            },
          ],
        },
      ],
    })
    const proxy = createAgentProxy({
      agents: {
        coder: {
          toolMode: 'client',
          agent: ({ clientTools }) =>
            new ToolLoopAgent({ model, tools: clientTools, allowSystemInMessages: true }),
        },
      },
      authorize: 'public',
    })
    const { origin, stop } = serve(proxy)
    try {
      const client = new Anthropic({ apiKey: 'test', baseURL: origin })
      const message = await client.messages.create({
        model: 'coder',
        max_tokens: 100,
        messages: [{ role: 'user', content: 'read a.ts' }],
        tools: [
          {
            name: 'read_file',
            input_schema: { type: 'object', properties: { path: { type: 'string' } } },
          },
        ],
      })

      expect(message.stop_reason).toBe('tool_use')
      const block = message.content.find((b) => b.type === 'tool_use')
      expect(block?.type).toBe('tool_use')
      expect(block && 'name' in block ? block.name : undefined).toBe('read_file')
      expect(block && 'input' in block ? block.input : undefined).toEqual({ path: 'a.ts' })
    } finally {
      stop()
    }
  })
})

describe('Anthropic wire conformance', () => {
  test('frames are event-named, and the stream ends at message_stop with no [DONE]', async () => {
    const { origin, stop } = withAgent([{ parts: [{ type: 'text', text: 'ab', chunks: 2 }] }])
    try {
      const { text, response } = await post(origin, {
        stream: true,
        messages: [{ role: 'user', content: 'hi' }],
      })

      expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8')
      expect(response.headers.get('request-id')).toMatch(/^req_/)
      expect(text).toContain('event: message_start')
      expect(text).toContain('event: content_block_delta')
      expect(text).toContain('event: message_delta')
      expect(text.trimEnd().endsWith('data: {"type":"message_stop"}')).toBe(true)
      // Anthropic has NO terminator sentinel — sending one is an OpenAI-ism.
      expect(text).not.toContain('[DONE]')
    } finally {
      stop()
    }
  })

  test('Claude Code posts to /v1/messages?beta=true and is routed', async () => {
    const { origin, stop } = withAgent([{ parts: [{ type: 'text', text: 'ok' }] }])
    try {
      const { response } = await post(origin, { messages: [{ role: 'user', content: 'hi' }] })
      expect(response.status).toBe(200)
    } finally {
      stop()
    }
  })

  test('thinking:{type:adaptive} is accepted, never 400', async () => {
    const { origin, stop } = withAgent([{ parts: [{ type: 'text', text: 'ok' }] }])
    try {
      const { response } = await post(origin, {
        messages: [{ role: 'user', content: 'hi' }],
        thinking: { type: 'adaptive' },
      })
      expect(response.status).toBe(200)
    } finally {
      stop()
    }
  })

  test('content block indices form a valid state machine', async () => {
    const { origin, stop } = withAgent([
      {
        parts: [
          { type: 'text', text: 'first', chunks: 2 },
          { type: 'tool-call', toolCallId: 't1', toolName: 'x', input: { a: 1 }, chunks: 2 },
        ],
      },
      // A tool call drives the loop to a second step; supplying it keeps this
      // test focused on block framing rather than on the error path.
      { parts: [{ type: 'text', text: 'done' }] },
    ])
    try {
      const { text } = await post(origin, {
        stream: true,
        messages: [{ role: 'user', content: 'hi' }],
      })
      const events = text
        .split('\n\n')
        .filter((f) => f.includes('data: '))
        .map(
          (f) => JSON.parse(f.slice(f.indexOf('data: ') + 6)) as { type: string; index?: number },
        )

      let open: number | undefined
      let expectedIndex = 0
      for (const event of events) {
        if (event.type === 'content_block_start') {
          expect(open).toBeUndefined() // never two blocks open at once
          expect(event.index).toBe(expectedIndex) // contiguous from 0
          open = event.index
          expectedIndex += 1
        } else if (event.type === 'content_block_delta') {
          expect(event.index).toBe(open) // no delta into a closed block
        } else if (event.type === 'content_block_stop') {
          expect(event.index).toBe(open)
          open = undefined
        }
      }
      expect(open).toBeUndefined() // every block closed
      // A two-step agent run collapses into ONE assistant turn carrying three
      // ordered blocks: text, tool_use, then the second step's text. Anthropic's
      // format expresses this natively; OpenAI's would have to flatten it.
      expect(expectedIndex).toBe(3)
    } finally {
      stop()
    }
  })

  test('an unsigned thinking block is dropped rather than forged', async () => {
    const { origin, stop } = withAgent([
      {
        parts: [
          { type: 'reasoning', text: 'pondering' },
          { type: 'text', text: 'answer' },
        ],
      },
    ])
    try {
      const { text } = await post(origin, {
        stream: true,
        messages: [{ role: 'user', content: 'hi' }],
      })
      expect(text).not.toContain('thinking')
      expect(text).toContain('answer')
    } finally {
      stop()
    }
  })

  test('a signed thinking block round-trips with its signature', async () => {
    const { origin, stop } = withAgent([
      {
        parts: [
          { type: 'reasoning', text: 'pondering', signature: 'sig_abc' },
          { type: 'text', text: 'answer' },
        ],
      },
    ])
    try {
      const { text } = await post(origin, {
        stream: true,
        messages: [{ role: 'user', content: 'hi' }],
      })
      expect(text).toContain('"type":"thinking"')
      expect(text).toContain('thinking_delta')
      expect(text).toContain('"signature":"sig_abc"')
    } finally {
      stop()
    }
  })
})

describe('request ingest', () => {
  test('a system ARRAY survives as one block per entry, order preserved', async () => {
    const { origin, stop, model } = withAgent([{ parts: [{ type: 'text', text: 'ok' }] }])
    try {
      await post(origin, {
        system: [
          { type: 'text', text: 'attribution block' },
          { type: 'text', text: 'user instructions' },
        ],
        messages: [{ role: 'user', content: 'hi' }],
      })
      const prompt = model.calls[0]?.prompt ?? []
      const systems = prompt.filter((m) => m.role === 'system')

      // Joining these (as most proxies do) would defeat Claude Code's positional
      // attribution strip and change the prompt-cache key.
      expect(systems).toHaveLength(2)
      expect(systems[0]?.content).toBe('attribution block')
      expect(systems[1]?.content).toBe('user instructions')
    } finally {
      stop()
    }
  })

  test('tool_result blocks are hoisted out of the user turn into a tool message', async () => {
    const { origin, stop, model } = withAgent([{ parts: [{ type: 'text', text: 'ok' }] }])
    try {
      await post(origin, {
        messages: [
          { role: 'user', content: 'read a.ts' },
          {
            role: 'assistant',
            content: [{ type: 'tool_use', id: 'tu_1', name: 'read_file', input: { path: 'a.ts' } }],
          },
          {
            role: 'user',
            content: [
              { type: 'tool_result', tool_use_id: 'tu_1', content: 'file contents' },
              { type: 'text', text: 'now explain it' },
            ],
          },
        ],
      })
      const prompt = model.calls[0]?.prompt ?? []
      const roles = prompt.map((m) => m.role)

      // The tool result answers the assistant turn, so it precedes the new user text.
      expect(roles).toEqual(['user', 'assistant', 'tool', 'user'])
      const toolMessage = prompt.find((m) => m.role === 'tool')
      const part = Array.isArray(toolMessage?.content) ? toolMessage.content[0] : undefined
      expect(part && 'toolCallId' in part ? part.toolCallId : undefined).toBe('tu_1')
      // The name is recovered from the earlier tool_use, since tool_result omits it.
      expect(part && 'toolName' in part ? part.toolName : undefined).toBe('read_file')
    } finally {
      stop()
    }
  })
})

describe('count_tokens', () => {
  test('returns exactly {input_tokens} and nothing else', async () => {
    const proxy = createAgentProxy({
      agents: {
        coder: {
          agent: new ToolLoopAgent({
            allowSystemInMessages: true,
            model: scriptedModel({ steps: [] }),
          }),
          toolMode: 'server',
        },
      },
      authorize: 'public',
      countTokens: ({ messages }) => messages.length * 10,
    })
    const { origin, stop } = serve(proxy)
    try {
      const response = await fetch(`${origin}/v1/messages/count_tokens`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'coder', messages: [{ role: 'user', content: 'hi' }] }),
      })
      const body = (await response.json()) as Record<string, unknown>

      expect(response.status).toBe(200)
      expect(body).toEqual({ input_tokens: 10 })
    } finally {
      stop()
    }
  })
})

describe('block-index invariants hold for arbitrary content', () => {
  test('indices stay contiguous and singly-open however parts interleave', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom('text', 'tool'), { minLength: 1, maxLength: 5 }),
        async (kinds) => {
          const parts = kinds.map((kind, i) =>
            kind === 'text'
              ? ({ type: 'text', text: `t${i}`, chunks: 2 } as const)
              : ({
                  type: 'tool-call',
                  toolCallId: `tool_${i}`,
                  toolName: `fn${i}`,
                  input: { i },
                  chunks: 2,
                } as const),
          )
          const { origin, stop } = withAgent([{ parts }, { parts: [] }])
          try {
            const { text } = await post(origin, {
              stream: true,
              messages: [{ role: 'user', content: 'hi' }],
            })
            const events = text
              .split('\n\n')
              .filter((f) => f.includes('data: '))
              .map(
                (f) =>
                  JSON.parse(f.slice(f.indexOf('data: ') + 6)) as {
                    type: string
                    index?: number
                  },
              )

            let open: number | undefined
            let next = 0
            for (const event of events) {
              if (event.type === 'content_block_start') {
                expect(open).toBeUndefined()
                expect(event.index).toBe(next)
                open = event.index
                next += 1
              } else if (event.type === 'content_block_delta') {
                expect(event.index).toBe(open)
              } else if (event.type === 'content_block_stop') {
                expect(event.index).toBe(open)
                open = undefined
              }
            }
            expect(open).toBeUndefined()
          } finally {
            stop()
          }
        },
      ),
      { numRuns: 12 },
    )
  })
})
