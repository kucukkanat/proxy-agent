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
app.get('/', (c) => c.text('ok'))
app.all('/v1/*', (c) => proxy(c.req.raw))

const server = Bun.serve({ port: 0, fetch: app.fetch, idleTimeout: 0 })
try {
  const own = await app.request('/')
  console.log(`${own.ok ? '✓' : '✗'} the host app's own routes still work`)

  const completion = await fetch(`${server.url.origin}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'coder', messages: [{ role: 'user', content: 'hi' }] }),
  })
  console.log(`${completion.ok ? '✓' : '✗'} POST /v1/chat/completions through Hono`)
  if (!own.ok || !completion.ok) process.exitCode = 1
} finally {
  server.stop(true)
}
