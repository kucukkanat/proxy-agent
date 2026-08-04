import { describe, expect, test } from 'bun:test'
import { ToolLoopAgent } from 'ai'
import { scriptedModel } from '../../testkit/src/index'
import { createAgentProxy } from '../src/index'
import type { AgentProxy, AgentProxyConfig } from '../src/types'
import { encodeFrame, frameOf, toEventStream } from '../src/wire/frame'

const serve = (proxy: AgentProxy) => {
  const server = Bun.serve({ port: 0, fetch: proxy, idleTimeout: 0 })
  return { origin: server.url.origin, stop: () => server.stop(true) }
}

const proxyWith = (config: Partial<AgentProxyConfig>, delayMs?: number) => {
  const model = scriptedModel({
    steps: [{ parts: [{ type: 'text', text: 'hello', chunks: 5 }] }],
    ...(delayMs === undefined ? {} : { delayMs }),
  })
  return {
    model,
    ...serve(
      createAgentProxy({
        agents: {
          coder: {
            agent: new ToolLoopAgent({ model, allowSystemInMessages: true }),
            toolMode: 'server',
          },
        },
        authorize: 'public',
        ...config,
      }),
    ),
  }
}

describe('heartbeats', () => {
  // Bun's default `idleTimeout` is 10 seconds and silently kills a quiet SSE
  // stream, so a model that thinks before its first token yields a dead socket.
  // Scaled down so the test is fast while exercising the same mechanism.
  test('a quiet stream still emits keepalive frames', async () => {
    const { origin, stop } = proxyWith({ heartbeatMs: 15 }, 40)
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          stream: true,
          messages: [{ role: 'user', content: 'hi' }],
        }),
      })
      const text = await response.text()
      const heartbeats = text
        .split('\n\n')
        .filter((f) => f.includes('"choices":[]') && !f.includes('usage'))

      expect(heartbeats.length).toBeGreaterThan(0)
      // Keepalives must not corrupt the payload.
      expect(text).toContain('data: [DONE]')
    } finally {
      stop()
    }
  })

  test('the Anthropic surface keepalive is a named ping event', async () => {
    const { origin, stop } = proxyWith({ heartbeatMs: 15 }, 40)
    try {
      const response = await fetch(`${origin}/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          max_tokens: 50,
          stream: true,
          messages: [{ role: 'user', content: 'hi' }],
        }),
      })
      const text = await response.text()

      expect(text).toContain('event: ping')
      expect(text).toContain('event: message_stop')
    } finally {
      stop()
    }
  })
})

describe('cancellation', () => {
  test('a client disconnect aborts the agent rather than leaving it running', async () => {
    const { origin, stop, model } = proxyWith({}, 30)
    try {
      const controller = new AbortController()
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          stream: true,
          messages: [{ role: 'user', content: 'hi' }],
        }),
        signal: controller.signal,
      })

      const reader = response.body?.getReader()
      await reader?.read()
      controller.abort()

      // The signal handed to the agent is the one that fired.
      const abortSignal = model.calls[0]?.abortSignal
      expect(abortSignal).toBeDefined()
      await Bun.sleep(50)
      expect(abortSignal?.aborted).toBe(true)
    } finally {
      stop()
    }
  })

  test('timeoutMs aborts a run that overruns its budget', async () => {
    // 400ms of scripted delay against a 30ms budget.
    const { origin, stop, model } = proxyWith({ timeoutMs: 30 }, 400)
    try {
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          stream: true,
          messages: [{ role: 'user', content: 'hi' }],
        }),
      })
      await response.text()

      expect(model.calls[0]?.abortSignal?.aborted).toBe(true)
    } finally {
      stop()
    }
  })
})

describe('error framing after headers are committed', () => {
  test('a mid-stream failure emits an error frame and no terminator', async () => {
    // A tool call the agent executes, then a second step the script lacks.
    const model = scriptedModel({
      steps: [{ parts: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'x', input: {} }] }],
    })
    const { origin, stop } = serve(
      createAgentProxy({
        agents: {
          coder: {
            agent: new ToolLoopAgent({ model, allowSystemInMessages: true }),
            toolMode: 'server',
          },
        },
        authorize: 'public',
      }),
    )
    try {
      const openai = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          stream: true,
          messages: [{ role: 'user', content: 'hi' }],
        }),
      })
      const text = await openai.text()

      // Headers were already sent, so the status stays 200 and the failure has
      // to travel in-band.
      expect(openai.status).toBe(200)
      expect(text).toContain('"error"')
      expect(text).not.toContain('[DONE]')
    } finally {
      stop()
    }
  })

  test('the Anthropic surface signals mid-stream failure as event: error with no message_stop', async () => {
    const model = scriptedModel({
      steps: [{ parts: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'x', input: {} }] }],
    })
    const { origin, stop } = serve(
      createAgentProxy({
        agents: {
          coder: {
            agent: new ToolLoopAgent({ model, allowSystemInMessages: true }),
            toolMode: 'server',
          },
        },
        authorize: 'public',
      }),
    )
    try {
      const response = await fetch(`${origin}/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'coder',
          max_tokens: 50,
          stream: true,
          messages: [{ role: 'user', content: 'hi' }],
        }),
      })
      const text = await response.text()

      // The Anthropic SDK throws on the EVENT NAME, so it must literally be `error`.
      expect(text).toContain('event: error')
      expect(text).not.toContain('event: message_stop')
    } finally {
      stop()
    }
  })
})

describe('SSE framing primitives', () => {
  test('OpenAI frames carry no event name; Anthropic frames do', () => {
    expect(encodeFrame(frameOf({ a: 1 }))).toBe('data: {"a":1}\n\n')
    expect(encodeFrame(frameOf({ a: 1 }, 'ping'))).toBe('event: ping\ndata: {"a":1}\n\n')
  })

  test('the stream closes even when the source is empty', async () => {
    async function* nothing() {}
    const stream = toEventStream(nothing(), {
      heartbeat: frameOf({}),
      heartbeatMs: 10_000,
      signal: new AbortController().signal,
    })
    const text = await new Response(stream).text()
    expect(text).toBe('')
  })

  test('an aborted client stops the pump instead of writing into a dead socket', async () => {
    async function* frames() {
      yield frameOf({ n: 1 })
      yield frameOf({ n: 2 })
    }
    const controller = new AbortController()
    controller.abort()
    const stream = toEventStream(frames(), {
      heartbeat: frameOf({}),
      heartbeatMs: 10_000,
      signal: controller.signal,
    })

    expect(await new Response(stream).text()).toBe('')
  })

  // Deno fires `request.signal`'s abort on SUCCESSFUL completion unless run with
  // --unstable-no-legacy-abort, and srvx's Node adapter had the same bug. An
  // abort arriving after the pump drained must not retroactively truncate what
  // was already written, nor schedule a heartbeat into a closed controller.
  test('an abort arriving after completion does not corrupt the response', async () => {
    async function* frames() {
      yield frameOf({ n: 1 })
      yield frameOf({ n: 2 })
    }
    const controller = new AbortController()
    const stream = toEventStream(frames(), {
      heartbeat: frameOf({}),
      heartbeatMs: 5,
      signal: controller.signal,
    })

    const text = await new Response(stream).text()
    controller.abort() // as Deno does on a healthy response
    await Bun.sleep(20) // long enough for a heartbeat tick to have fired

    expect(text).toBe('data: {"n":1}\n\ndata: {"n":2}\n\n')
  })
})
