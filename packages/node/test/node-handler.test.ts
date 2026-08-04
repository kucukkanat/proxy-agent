import { describe, expect, test } from 'bun:test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ToolLoopAgent } from 'ai'
import { createAgentProxy } from '../../core/src/index'
import { scriptedModel } from '../../testkit/src/index'
import { toNodeHandler } from '../src/index'

const listen = (handler: ReturnType<typeof toNodeHandler>) =>
  new Promise<{ origin: string; close: () => Promise<void> }>((resolve) => {
    const server = createServer(handler)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo
      resolve({
        origin: `http://127.0.0.1:${address.port}`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      })
    })
  })

const proxy = () =>
  createAgentProxy({
    agents: {
      coder: {
        agent: new ToolLoopAgent({
          allowSystemInMessages: true,
          model: scriptedModel({
            steps: [{ parts: [{ type: 'text', text: 'hi there', chunks: 3 }] }],
          }),
        }),
        toolMode: 'server',
      },
    },
    authorize: 'public',
  })

describe('node:http bridge', () => {
  test('serves a non-streaming completion', async () => {
    const server = await listen(toNodeHandler(proxy()))
    try {
      const response = await fetch(`${server.origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'coder', messages: [{ role: 'user', content: 'hi' }] }),
      })
      const body = (await response.json()) as {
        choices: { message: { content: string } }[]
      }

      expect(response.status).toBe(200)
      expect(body.choices[0]?.message.content).toBe('hi there')
    } finally {
      await server.close()
    }
  })

  test('streams SSE with chunked encoding rather than buffering it', async () => {
    const server = await listen(toNodeHandler(proxy()))
    try {
      const response = await fetch(`${server.origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          stream: true,
          messages: [{ role: 'user', content: 'hi' }],
        }),
      })
      const text = await response.text()

      expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8')
      // A Content-Length would mean the body was buffered whole before sending.
      expect(response.headers.get('content-length')).toBeNull()
      expect(text).toContain('data: [DONE]')
    } finally {
      await server.close()
    }
  })

  test('the models endpoint works through the bridge', async () => {
    const server = await listen(toNodeHandler(proxy()))
    try {
      const response = await fetch(`${server.origin}/v1/models`)
      const body = (await response.json()) as { data: { id: string }[] }
      expect(body.data.map((m) => m.id)).toEqual(['coder'])
    } finally {
      await server.close()
    }
  })
})
