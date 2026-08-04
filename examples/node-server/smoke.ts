import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createAgentProxy } from '@agent-proxy/core'
import { toNodeHandler } from '@agent-proxy/node'
import { scriptedModel } from '@agent-proxy/testkit'
import { ToolLoopAgent } from 'ai'

const proxy = createAgentProxy({
  agents: {
    coder: {
      // A FACTORY: each request gets a fresh scripted model. A shared instance
      // would be exhausted after the first request.
      agent: () =>
        new ToolLoopAgent({
          allowSystemInMessages: true,
          model: scriptedModel({ steps: [{ parts: [{ type: 'text', text: 'Hi from Node.' }] }] }),
        }),
      toolMode: 'server',
    },
  },
  authorize: 'public',
})

const server = createServer(toNodeHandler(proxy))
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

try {
  const completion = await fetch(`${origin}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'coder', messages: [{ role: 'user', content: 'hi' }] }),
  })
  console.log(`${completion.ok ? '✓' : '✗'} POST /v1/chat/completions through node:http`)

  const stream = await fetch(`${origin}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'coder',
      stream: true,
      messages: [{ role: 'user', content: 'hi' }],
    }),
  })
  const streamed = (await stream.text()).includes('[DONE]')
  console.log(`${streamed ? '✓' : '✗'} SSE streams rather than buffering`)
  if (!completion.ok || !streamed) process.exitCode = 1
} finally {
  server.close()
}
