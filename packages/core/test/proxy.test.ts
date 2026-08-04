import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { jsonSchema, ToolLoopAgent, tool } from 'ai'
import { scriptedModel } from '../../testkit/src/index'
import { createAgentProxy } from '../src/index'
import type { AgentProxy } from '../src/types'

const bareAgent = () => new ToolLoopAgent({ model: scriptedModel({ steps: [] }) })

const toolOwningAgent = () =>
  new ToolLoopAgent({
    model: scriptedModel({ steps: [] }),
    tools: {
      search: tool({
        inputSchema: jsonSchema<{ q: string }>({
          type: 'object',
          properties: { q: { type: 'string' } },
          required: ['q'],
        }),
        execute: () => 'result',
      }),
    },
  })

/**
 * A real server on a real port. Nothing is mocked: these are the same code paths
 * a Bun deployment runs, exercised by real `fetch` calls.
 */
const serve = (proxy: AgentProxy) => {
  const server = Bun.serve({ port: 0, fetch: proxy, idleTimeout: 0 })
  return {
    origin: server.url.origin,
    stop: () => server.stop(true),
  }
}

describe('config validation happens at construction', () => {
  test('an empty registry is rejected', () => {
    expect(() => createAgentProxy({ agents: {}, authorize: 'public' })).toThrow(
      /at least one entry/,
    )
  })

  // The plan's boot-time half of the tool-mode invariant: a prebuilt agent that
  // owns tools can never satisfy client mode, because `Agent.stream()` has no
  // `tools` parameter to inject the caller's through.
  test('a prebuilt agent owning tools cannot be registered in client mode', () => {
    expect(() =>
      createAgentProxy({
        agents: { coder: { agent: toolOwningAgent(), toolMode: 'client' } },
        authorize: 'public',
      }),
    ).toThrow(/toolMode: 'client'.*owning tools \[search\]/s)
  })

  test('the same agent in server mode is fine', () => {
    expect(() =>
      createAgentProxy({
        agents: { coder: { agent: toolOwningAgent(), toolMode: 'server' } },
        authorize: 'public',
      }),
    ).not.toThrow()
  })

  test('a factory in client mode is allowed — it receives the caller tools', () => {
    expect(() =>
      createAgentProxy({
        agents: { coder: { agent: () => toolOwningAgent(), toolMode: 'client' } },
        authorize: 'public',
      }),
    ).not.toThrow()
  })

  test('two agents claiming the same model string is a configuration error', () => {
    expect(() =>
      createAgentProxy({
        agents: {
          a: { agent: bareAgent(), toolMode: 'server', aliases: ['gpt-4o'] },
          b: { agent: bareAgent(), toolMode: 'server', aliases: ['gpt-4o'] },
        },
        authorize: 'public',
      }),
    ).toThrow(/claimed by both/)
  })
})

describe('a running proxy', () => {
  let origin = ''
  let stop = () => {}

  beforeAll(() => {
    const proxy = createAgentProxy({
      agents: {
        coder: {
          agent: bareAgent(),
          toolMode: 'server',
          aliases: ['gpt-4o'],
          displayName: 'Coder',
        },
        researcher: { agent: bareAgent(), toolMode: 'server' },
      },
      authorize: (request) => request.headers.get('authorization') === 'Bearer secret',
    })
    const server = serve(proxy)
    origin = server.origin
    stop = server.stop
  })
  afterAll(() => stop())

  const auth = { authorization: 'Bearer secret' }

  test('the startup probe needs no credentials', async () => {
    const response = await fetch(`${origin}/`, { method: 'HEAD' })
    expect(response.status).toBe(200)
  })

  test('CORS preflight is answered', async () => {
    const response = await fetch(`${origin}/v1/messages`, { method: 'OPTIONS' })
    expect(response.status).toBe(204)
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
  })

  test('missing credentials produce an OpenAI-shaped 401', async () => {
    const response = await fetch(`${origin}/v1/models`)
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({
      error: {
        message: 'Incorrect API key provided.',
        type: 'invalid_request_error',
        param: null,
        code: 'invalid_api_key',
      },
    })
  })

  test('missing credentials produce an Anthropic-shaped 401 for Anthropic clients', async () => {
    const response = await fetch(`${origin}/v1/models`, {
      headers: { 'anthropic-version': '2023-06-01' },
    })
    expect(response.status).toBe(401)
    const body = (await response.json()) as { type: string; error: { type: string } }
    expect(body.type).toBe('error')
    expect(body.error.type).toBe('authentication_error')
    expect(response.headers.get('request-id')).toMatch(/^req_/)
  })

  test('unknown paths 404 with the real envelope', async () => {
    const response = await fetch(`${origin}/v1/embeddings`, { method: 'POST', headers: auth })
    expect(response.status).toBe(404)
    const body = (await response.json()) as { error: { message: string } }
    expect(body.error.message).toContain('/v1/embeddings')
  })

  describe('GET /v1/models', () => {
    test('lists agent ids verbatim for OpenAI clients', async () => {
      const response = await fetch(`${origin}/v1/models`, { headers: auth })
      const body = (await response.json()) as {
        object: string
        data: { id: string; object: string; created: number; owned_by: string }[]
      }
      expect(response.status).toBe(200)
      expect(body.object).toBe('list')
      expect(body.data.map((m) => m.id)).toEqual(['coder', 'researcher'])
      expect(body.data[0]?.object).toBe('model')
      expect(body.data[0]?.owned_by).toBe('agent-proxy')
    })

    test('created is epoch SECONDS, not milliseconds', async () => {
      const response = await fetch(`${origin}/v1/models`, { headers: auth })
      const body = (await response.json()) as { data: { created: number }[] }
      const created = body.data[0]?.created ?? 0
      // A millisecond value would put this far in the future; seconds keeps it near now.
      expect(created).toBeLessThan(Date.now() / 1000 + 60)
      expect(created).toBeGreaterThan(1_700_000_000)
    })

    // Claude Code discards any model whose id does not start with `claude` or
    // `anthropic`, so an agent named `coder` would silently never appear.
    test('advertises claude- prefixed ids to Anthropic clients', async () => {
      const response = await fetch(`${origin}/v1/models`, {
        headers: { ...auth, 'anthropic-version': '2023-06-01' },
      })
      const body = (await response.json()) as {
        data: { id: string; display_name: string }[]
        first_id: string
        has_more: boolean
      }
      expect(body.data.map((m) => m.id)).toEqual(['claude-coder', 'claude-researcher'])
      expect(body.data[0]?.display_name).toBe('Coder')
      expect(body.has_more).toBe(false)
      expect(body.first_id).toBe('claude-coder')
    })

    test('a single model can be fetched by either id form', async () => {
      for (const id of ['coder', 'claude-coder']) {
        const response = await fetch(`${origin}/v1/models/${id}`, { headers: auth })
        expect(response.status).toBe(200)
      }
    })

    test('an unknown model 404s rather than falling back', async () => {
      const response = await fetch(`${origin}/v1/models/nope`, { headers: auth })
      expect(response.status).toBe(404)
      const body = (await response.json()) as { error: { code: string } }
      expect(body.error.code).toBe('model_not_found')
    })
  })

  describe('routing', () => {
    // Claude Code posts to `/v1/messages?beta=true`; a query-sensitive matcher
    // would 404 every real request it makes.
    test('?beta=true reaches the messages route', async () => {
      const response = await fetch(`${origin}/v1/messages?beta=true`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: '{}',
      })
      // M2 implements inference; reaching a non-404 proves the route matched.
      expect(response.status).not.toBe(404)
    })

    test('the per-agent path prefix reaches the endpoint', async () => {
      const response = await fetch(`${origin}/agents/coder/v1/messages`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: '{}',
      })
      expect(response.status).not.toBe(404)
    })

    test('an unknown agent in the path prefix 404s', async () => {
      const response = await fetch(`${origin}/agents/nope/v1/messages`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: '{}',
      })
      expect(response.status).toBe(404)
    })
  })

  test('count_tokens 404s when unconfigured, so clients estimate locally', async () => {
    const response = await fetch(`${origin}/v1/messages/count_tokens`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: '{}',
    })
    expect(response.status).toBe(404)
  })
})
