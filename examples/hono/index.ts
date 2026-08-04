/**
 * Mounted into an existing Hono app.
 *
 * `app.all('/v1/*', …)` rather than `app.mount()`: mount REWRITES the path,
 * stripping the prefix before the handler sees it, so the proxy would receive
 * `/chat/completions` and 404.
 */
import { createAgentProxy } from '@agent-proxy/core'
import { scriptedModel } from '@agent-proxy/testkit'
import { ToolLoopAgent } from 'ai'
import { Hono } from 'hono'

const proxy = createAgentProxy({
  agents: {
    coder: {
      // A FACTORY: each request gets a fresh scripted model.
      agent: () =>
        new ToolLoopAgent({
          allowSystemInMessages: true,
          model: scriptedModel({ steps: [{ parts: [{ type: 'text', text: 'Hi from Hono.' }] }] }),
        }),
      toolMode: 'server',
    },
  },
  authorize: 'public',
})

const app = new Hono()

app.get('/', (c) => c.text('This app also serves an OpenAI-compatible API at /v1'))

// `c.req.raw` is the underlying Request — exactly what the proxy wants.
app.all('/v1/*', (c) => proxy(c.req.raw))
app.all('/agents/*', (c) => proxy(c.req.raw))

export default { fetch: app.fetch, port: Number(process.env['PORT'] ?? 3000), idleTimeout: 0 }
