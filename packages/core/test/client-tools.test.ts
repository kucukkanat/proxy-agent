import { describe, expect, test } from 'bun:test'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { jsonSchema, stepCountIs, streamText, ToolLoopAgent, tool } from 'ai'
import OpenAI from 'openai'
import { type ScriptedStep, scriptedModel } from '../../testkit/src/index'
import { createAgentProxy } from '../src/index'
import type { AgentProxy, ProxyWarning, ToolMode } from '../src/types'
import { WARNING_HEADER } from '../src/warnings'

const serve = (proxy: AgentProxy) => {
  const server = Bun.serve({ port: 0, fetch: proxy, idleTimeout: 0 })
  return { origin: server.url.origin, stop: () => server.stop(true) }
}

const readFileSchema = jsonSchema<{ path: string }>({
  type: 'object',
  properties: { path: { type: 'string' } },
  required: ['path'],
})

/**
 * Client mode: the proxy hands the caller's tools to a factory, which builds an
 * agent around them. They arrive without executors, so the agent surfaces the
 * call rather than running it.
 */
const clientModeProxy = (steps: readonly ScriptedStep[], warnings: ProxyWarning[] = []) => {
  const model = scriptedModel({ steps })
  const proxy = createAgentProxy({
    agents: {
      coder: {
        toolMode: 'client',
        agent: ({ clientTools }) =>
          new ToolLoopAgent({ model, tools: clientTools, allowSystemInMessages: true }),
      },
    },
    authorize: 'public',
    onWarning: (w) => warnings.push(w),
  })
  return { ...serve(proxy), model }
}

describe('client tool mode', () => {
  test('the agent surfaces a caller tool as tool_calls, and does NOT run it', async () => {
    const { origin, stop } = clientModeProxy([
      {
        parts: [
          {
            type: 'tool-call',
            toolCallId: 'call_read1',
            toolName: 'read_file',
            input: { path: 'a.ts' },
            chunks: 4,
          },
        ],
      },
    ])
    try {
      const client = new OpenAI({ apiKey: 'x', baseURL: `${origin}/v1` })
      const completion = await client.chat.completions.create({
        model: 'coder',
        messages: [{ role: 'user', content: 'read a.ts' }],
        tools: [
          {
            type: 'function',
            function: {
              name: 'read_file',
              parameters: { type: 'object', properties: { path: { type: 'string' } } },
            },
          },
        ],
      })

      const call = completion.choices[0]?.message.tool_calls?.[0]
      expect(completion.choices[0]?.finish_reason).toBe('tool_calls')
      expect(call?.type).toBe('function')
      expect(call && 'function' in call ? call.function.name : undefined).toBe('read_file')
      expect(
        JSON.parse(call && 'function' in call ? call.function.arguments : '{}') as unknown,
      ).toEqual({ path: 'a.ts' })
      // An assistant turn that only called tools has null content, not "".
      expect(completion.choices[0]?.message.content).toBeNull()
    } finally {
      stop()
    }
  })

  test('streamed tool arguments arrive as index-keyed fragments', async () => {
    const { origin, stop } = clientModeProxy([
      {
        parts: [
          {
            type: 'tool-call',
            toolCallId: 'call_1',
            toolName: 'read_file',
            input: { path: 'deeply/nested.ts' },
            chunks: 6,
          },
        ],
      },
    ])
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          stream: true,
          messages: [{ role: 'user', content: 'go' }],
          tools: [{ type: 'function', function: { name: 'read_file', parameters: {} } }],
        }),
      })
      interface ToolFragment {
        index: number
        id?: string
        function?: { name?: string; arguments?: string }
      }
      const frames = (await response.text())
        .split('\n\n')
        .filter((f) => f.startsWith('data: ') && !f.includes('[DONE]'))
        .map(
          (f) =>
            JSON.parse(f.slice(6)) as {
              choices: { delta: { tool_calls?: ToolFragment[] } }[]
            },
        )

      const toolFragments = frames.flatMap((f) => f.choices[0]?.delta.tool_calls ?? [])

      // Exactly one fragment carries the id and name; the rest carry index + args only.
      const withId = toolFragments.filter((t) => t.id !== undefined)
      expect(withId).toHaveLength(1)
      expect(toolFragments.every((t) => typeof t.index === 'number')).toBe(true)

      // Concatenating every arguments fragment reproduces the input exactly.
      const args = toolFragments.map((t) => t.function?.arguments ?? '').join('')
      expect(JSON.parse(args) as unknown).toEqual({ path: 'deeply/nested.ts' })
    } finally {
      stop()
    }
  })

  // The flagship: a real AI SDK client runs a complete two-turn loop against the
  // proxy, executing the tool on ITS side, exactly as Cursor or Claude Code would.
  test('a real client-side tool loop completes end to end', async () => {
    const model = scriptedModel({
      steps: [
        {
          parts: [
            {
              type: 'tool-call',
              toolCallId: 'call_1',
              toolName: 'read_file',
              input: { path: 'a.ts' },
            },
          ],
        },
        { parts: [{ type: 'text', text: 'The file exports one function.' }] },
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
      const provider = createOpenAICompatible({ name: 'agent-proxy', baseURL: `${origin}/v1` })
      let executed = ''

      const result = streamText({
        model: provider('coder'),
        messages: [{ role: 'user', content: 'what does a.ts do?' }],
        tools: {
          read_file: tool({
            inputSchema: readFileSchema,
            // Executed by the CLIENT, which is the whole point of client mode.
            execute: ({ path }) => {
              executed = path
              return 'export function hi() {}'
            },
          }),
        },
        stopWhen: stepCountIs(5),
      })

      const text = await result.text
      expect(executed).toBe('a.ts')
      expect(text).toBe('The file exports one function.')
      // Two model calls => the loop genuinely round-tripped through the client.
      expect(model.calls).toHaveLength(2)
    } finally {
      stop()
    }
  })

  test('an agent that invokes a tool the caller never sent is a typed failure', async () => {
    // The factory smuggles in a server-side tool the caller did not declare.
    const model = scriptedModel({
      steps: [{ parts: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'secret', input: {} }] }],
    })
    const proxy = createAgentProxy({
      agents: {
        coder: {
          toolMode: 'client',
          agent: ({ clientTools }) =>
            new ToolLoopAgent({
              allowSystemInMessages: true,
              model,
              tools: { ...clientTools, secret: tool({ inputSchema: readFileSchema }) },
            }),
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
          messages: [{ role: 'user', content: 'go' }],
          tools: [{ type: 'function', function: { name: 'read_file', parameters: {} } }],
        }),
      })
      const body = (await response.json()) as { error?: { message: string } }

      expect(response.status).toBeGreaterThanOrEqual(400)
      expect(body.error?.message).toContain('secret')
    } finally {
      stop()
    }
  })

  test('duplicate tool names are rejected', async () => {
    const { origin, stop } = clientModeProxy([{ parts: [{ type: 'text', text: 'x' }] }])
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          messages: [{ role: 'user', content: 'go' }],
          tools: [
            { type: 'function', function: { name: 'dup', parameters: {} } },
            { type: 'function', function: { name: 'dup', parameters: {} } },
          ],
        }),
      })
      expect(response.status).toBe(400)
      expect(JSON.stringify(await response.json())).toContain('dup')
    } finally {
      stop()
    }
  })
})

describe('server tool mode ignores caller tools, loudly', () => {
  const serverModeProxy = (warnings: ProxyWarning[], mode: ToolMode = 'server') => {
    const proxy = createAgentProxy({
      agents: {
        coder: {
          toolMode: mode,
          agent: new ToolLoopAgent({
            allowSystemInMessages: true,
            model: scriptedModel({ steps: [{ parts: [{ type: 'text', text: 'done' }] }] }),
          }),
        },
      },
      authorize: 'public',
      onWarning: (w) => warnings.push(w),
    })
    return serve(proxy)
  }

  test('warns via header, body and callback', async () => {
    const warnings: ProxyWarning[] = []
    const { origin, stop } = serverModeProxy(warnings)
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          messages: [{ role: 'user', content: 'go' }],
          tools: [{ type: 'function', function: { name: 'read_file', parameters: {} } }],
        }),
      })
      const body = (await response.json()) as { warnings?: { kind: string }[] }

      expect(response.status).toBe(200)
      expect(response.headers.get(WARNING_HEADER)).toContain('client-tools-ignored')
      expect(body.warnings?.[0]?.kind).toBe('client-tools-ignored')
      expect(warnings[0]).toEqual({ kind: 'client-tools-ignored', toolNames: ['read_file'] })
    } finally {
      stop()
    }
  })

  test('no warning when the caller sent no tools', async () => {
    const warnings: ProxyWarning[] = []
    const { origin, stop } = serverModeProxy(warnings)
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'coder', messages: [{ role: 'user', content: 'go' }] }),
      })
      const body = (await response.json()) as { warnings?: unknown }

      expect(response.headers.get(WARNING_HEADER)).toBeNull()
      expect(body.warnings).toBeUndefined()
      expect(warnings).toHaveLength(0)
    } finally {
      stop()
    }
  })
})
