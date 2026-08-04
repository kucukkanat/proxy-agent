import { describe, expect, test } from 'bun:test'
import { jsonSchema, ToolLoopAgent, tool } from 'ai'
import { scriptedModel } from '../src/index'

const readPathSchema = jsonSchema<{ path: string }>({
  type: 'object',
  properties: { path: { type: 'string' } },
  required: ['path'],
  additionalProperties: false,
})

describe('scriptedModel drives a real ToolLoopAgent', () => {
  test('streams text and reports usage', async () => {
    const model = scriptedModel({
      steps: [
        {
          parts: [{ type: 'text', text: 'hello world', chunks: 3 }],
          usage: { inputTokens: 11, outputTokens: 2 },
        },
      ],
    })
    const agent = new ToolLoopAgent({ model })

    const result = await agent.stream({ messages: [{ role: 'user', content: 'hi' }] })

    expect(await result.text).toBe('hello world')
    expect(await result.finishReason).toBe('stop')
    const usage = await result.usage
    expect(usage.inputTokens).toBe(11)
    expect(usage.outputTokens).toBe(2)
    expect(model.calls).toHaveLength(1)
  })

  test('text arrives as multiple deltas, not one blob', async () => {
    const model = scriptedModel({
      steps: [{ parts: [{ type: 'text', text: 'abcdef', chunks: 3 }] }],
    })
    const agent = new ToolLoopAgent({ model })

    const result = await agent.stream({ messages: [{ role: 'user', content: 'hi' }] })
    const deltas: string[] = []
    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') deltas.push(part.text)
    }

    expect(deltas).toEqual(['ab', 'cd', 'ef'])
  })
})

describe('the client-tool forwarding mechanism', () => {
  // The entire `toolMode: 'client'` design rests on this: a tool with no `execute`
  // is a documented loop-exit condition, so registering the caller's tools without
  // an executor makes the agent surface the call instead of running it. Asserting it
  // here means an SDK change breaks a named test rather than the wire behaviour.
  test('a tool WITHOUT execute halts the loop and surfaces the call', async () => {
    const model = scriptedModel({
      steps: [
        {
          parts: [
            { type: 'tool-call', toolCallId: 'call_1', toolName: 'read', input: { path: 'a.ts' } },
          ],
        },
      ],
    })
    const agent = new ToolLoopAgent({
      model,
      tools: { read: tool({ inputSchema: readPathSchema }) },
    })

    const result = await agent.stream({ messages: [{ role: 'user', content: 'read a.ts' }] })
    const toolCalls = await result.toolCalls

    expect(await result.finishReason).toBe('tool-calls')
    expect(toolCalls).toHaveLength(1)
    expect(toolCalls[0]?.toolName).toBe('read')
    expect(toolCalls[0]?.input).toEqual({ path: 'a.ts' })
    // Exactly one model call proves the loop stopped rather than continuing.
    expect(model.calls).toHaveLength(1)
  })

  test('a tool WITH execute continues the loop to a second step', async () => {
    const model = scriptedModel({
      steps: [
        {
          parts: [
            { type: 'tool-call', toolCallId: 'call_1', toolName: 'read', input: { path: 'a.ts' } },
          ],
        },
        { parts: [{ type: 'text', text: 'the file says hi' }] },
      ],
    })
    const agent = new ToolLoopAgent({
      model,
      tools: {
        read: tool({
          inputSchema: readPathSchema,
          execute: ({ path }) => `contents of ${path}`,
        }),
      },
    })

    const result = await agent.stream({ messages: [{ role: 'user', content: 'read a.ts' }] })

    expect(await result.text).toBe('the file says hi')
    expect(await result.finishReason).toBe('stop')
    expect(model.calls).toHaveLength(2)
  })

  test('fragmented tool-call arguments reassemble exactly', async () => {
    const model = scriptedModel({
      steps: [
        {
          parts: [
            {
              type: 'tool-call',
              toolCallId: 'call_1',
              toolName: 'read',
              input: { path: 'deeply/nested/file.ts' },
              chunks: 7,
            },
          ],
        },
      ],
    })
    const agent = new ToolLoopAgent({
      model,
      tools: { read: tool({ inputSchema: readPathSchema }) },
    })

    const result = await agent.stream({ messages: [{ role: 'user', content: 'read it' }] })
    const toolCalls = await result.toolCalls

    expect(toolCalls[0]?.input).toEqual({ path: 'deeply/nested/file.ts' })
  })
})

describe('failing loud', () => {
  test('exhausting the script throws instead of looping', async () => {
    const model = scriptedModel({
      steps: [
        {
          parts: [
            { type: 'tool-call', toolCallId: 'call_1', toolName: 'read', input: { path: 'a.ts' } },
          ],
        },
      ],
    })
    const agent = new ToolLoopAgent({
      model,
      tools: { read: tool({ inputSchema: readPathSchema, execute: () => 'x' }) },
    })

    const result = await agent.stream({ messages: [{ role: 'user', content: 'go' }] })
    const types: string[] = []
    let errorText = ''
    for await (const part of result.fullStream) {
      types.push(part.type)
      if (part.type === 'error') errorText = String(part.error)
    }

    expect(errorText).toMatch(/exhausted after 1 step/)

    // Three properties of agent failure that the wire layer must respect:
    //
    // 1. The stream does NOT reject — the error arrives as a stream part. Any
    //    proxy that only try/catches around the agent call sees a clean success.
    // 2. `finishReason` is 'other', and `text` is empty. Mapping 'other' to
    //    'stop' would return HTTP 200 with empty content and finish_reason
    //    "stop" — a failed run indistinguishable from a successful empty one.
    // 3. NO 'finish' part is emitted. The wire layer cannot assume `finish`
    //    always arrives to close out a response.
    expect(await result.finishReason).toBe('other')
    expect(await result.text).toBe('')
    expect(types).toContain('error')
    expect(types).not.toContain('finish')
  })

  test('tool-call fragments that do not reassemble are rejected at construction', () => {
    expect(() =>
      scriptedModel({
        steps: [
          {
            parts: [
              {
                type: 'tool-call',
                toolCallId: 'call_1',
                toolName: 'read',
                input: { path: 'a.ts' },
                chunks: ['{"path"', ':"WRONG"}'],
              },
            ],
          },
        ],
      }),
    ).toThrow(/fragments concatenate to/)
  })
})
