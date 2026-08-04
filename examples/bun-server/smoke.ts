/** Boots the example and issues one request of each shape. */
import { createAgentProxy } from '@agent-proxy/core'
import { serve } from '@agent-proxy/core/serve'
import { scriptedModel } from '@agent-proxy/testkit'
import { ToolLoopAgent } from 'ai'

const steps = [{ parts: [{ type: 'text' as const, text: 'Hello.', chunks: 2 }] }]

const proxy = createAgentProxy({
  agents: {
    // A FACTORY, so every request gets a fresh scripted model. A single shared
    // instance would be exhausted after the first request.
    coder: {
      agent: () =>
        new ToolLoopAgent({ model: scriptedModel({ steps, allowSystemInMessages: true }) }),
      toolMode: 'server',
    },
  },
  authorize: 'public',
})
const server = serve(proxy, { port: 0 })

const check = async (label: string, ok: boolean) => {
  console.log(`${ok ? '✓' : '✗'} ${label}`)
  if (!ok) process.exitCode = 1
}

try {
  const models = await fetch(`${server.url}/v1/models`)
  await check('GET /v1/models', models.ok)

  const completion = await fetch(`${server.url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'coder', messages: [{ role: 'user', content: 'hi' }] }),
  })
  await check('POST /v1/chat/completions', completion.ok)

  const stream = await fetch(`${server.url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'coder',
      stream: true,
      messages: [{ role: 'user', content: 'hi' }],
    }),
  })
  await check('POST /v1/chat/completions (stream)', (await stream.text()).includes('[DONE]'))

  const message = await fetch(`${server.url}/v1/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'coder',
      max_tokens: 64,
      messages: [{ role: 'user', content: 'hi' }],
    }),
  })
  await check('POST /v1/messages', message.ok)
} finally {
  await server.stop()
}
