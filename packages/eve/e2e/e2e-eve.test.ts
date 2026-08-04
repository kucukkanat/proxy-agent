import { describe, expect, test } from 'bun:test'
import { createAgentProxy } from '../../core/src/index'
import { fromEveHttp } from '../src/index'

/**
 * End-to-end against a REAL eve server, with no mocking anywhere.
 *
 * `eve dev` takes ~20s to boot and needs a scaffolded project, so this is an E2E
 * test rather than part of `bun test`. Point EVE_BASE_URL at a running instance
 * (see the spike notes in the plan) and run `bun run test:e2e`.
 */
const baseUrl = process.env['EVE_BASE_URL']

const describeIfEve = baseUrl === undefined ? describe.skip : describe

describeIfEve('a real eve agent behind the proxy', () => {
  const proxy = () =>
    createAgentProxy({
      agents: {
        researcher: {
          agent: fromEveHttp({ baseUrl: baseUrl ?? '' }),
          toolMode: 'server',
          displayName: 'eve researcher',
        },
      },
      authorize: 'public',
    })

  const serve = () => {
    const server = Bun.serve({ port: 0, fetch: proxy(), idleTimeout: 0 })
    return { origin: server.url.origin, stop: () => server.stop(true) }
  }

  test('OpenAI clients get a completion from an eve agent', async () => {
    const { origin, stop } = serve()
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'researcher',
          messages: [{ role: 'user', content: 'hello' }],
        }),
      })
      const body = (await response.json()) as {
        choices: { message: { content: string }; finish_reason: string }[]
      }

      expect(response.status).toBe(200)
      expect(body.choices[0]?.message.content.length).toBeGreaterThan(0)
      expect(body.choices[0]?.finish_reason).toBe('stop')
    } finally {
      stop()
    }
  })

  test('Anthropic clients get a message from the same eve agent', async () => {
    const { origin, stop } = serve()
    try {
      const response = await fetch(`${origin}/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'researcher',
          max_tokens: 256,
          messages: [{ role: 'user', content: 'hello' }],
        }),
      })
      const body = (await response.json()) as {
        content: { type: string; text?: string }[]
        stop_reason: string
      }

      expect(response.status).toBe(200)
      expect(body.content[0]?.type).toBe('text')
      expect(body.stop_reason).toBe('end_turn')
    } finally {
      stop()
    }
  })

  test('streaming works through the eve source', async () => {
    const { origin, stop } = serve()
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'researcher',
          stream: true,
          messages: [{ role: 'user', content: 'hello' }],
        }),
      })
      const text = await response.text()

      expect(text).toContain('data: ')
      expect(text.endsWith('data: [DONE]\n\n')).toBe(true)
      // More than one delta proves it streamed rather than arriving whole.
      expect(text.split('"content"').length).toBeGreaterThan(2)
    } finally {
      stop()
    }
  })
})
