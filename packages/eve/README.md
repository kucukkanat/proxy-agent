# @agent-proxy/eve

Serve a [Vercel eve](https://eve.dev) agent through
[`@agent-proxy/core`](../core), as an OpenAI- and Anthropic-compatible API.

```sh
bun add @agent-proxy/core @agent-proxy/eve
```

Every example below is a complete file, verified to compile by
`bun run check:docs`.

```ts
import { createAgentProxy } from '@agent-proxy/core'
import { fromEveHttp } from '@agent-proxy/eve'

const proxy = createAgentProxy({
  agents: {
    researcher: {
      agent: fromEveHttp({ baseUrl: 'https://my-eve-agent.vercel.app' }),
      // eve agents are server-mode only — see below.
      toolMode: 'server',
    },
  },
  authorize: 'public',
})

Bun.serve({ port: 3000, fetch: proxy, idleTimeout: 0 })
console.log('listening on http://localhost:3000')
```

Any OpenAI or Anthropic client now talks to your eve agent.

## Alongside AI SDK agents

One proxy can serve both kinds side by side — the wire layer never learns which
runtime answered:

```ts
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'
import { fromEveHttp } from '@agent-proxy/eve'

const proxy = createAgentProxy({
  agents: {
    coder: {
      agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }),
      toolMode: 'server',
    },
    researcher: {
      agent: fromEveHttp({
        baseUrl: process.env['EVE_BASE_URL'] ?? 'http://127.0.0.1:2000',
        token: process.env['EVE_TOKEN'],
        // 'task' never parks for input, which is the only coherent choice
        // behind a completion API. This is the default.
        mode: 'task',
      }),
      toolMode: 'server',
      displayName: 'eve researcher',
    },
  },
  authorize: 'public',
})

Bun.serve({ port: 3000, fetch: proxy, idleTimeout: 0 })
```

## Translating an event stream yourself

`normalizeEveStream` is exported separately, if you want eve's events as
canonical proxy events without running a server:

```ts
import { type EveStreamEvent, normalizeEveStream } from '@agent-proxy/eve'

async function* recorded(): AsyncIterable<EveStreamEvent> {
  const meta = { at: '2026-08-05T00:00:00Z', id: 'evt_1' }
  yield { type: 'session.started', data: {}, meta }
  yield {
    type: 'message.appended',
    data: { messageDelta: 'hello', messageSoFar: 'hello', stepIndex: 0 },
    meta: { ...meta, id: 'evt_2' },
  }
  yield {
    type: 'step.completed',
    data: { finishReason: 'stop', usage: { inputTokens: 10, outputTokens: 2 } },
    meta: { ...meta, id: 'evt_3' },
  }
  yield { type: 'session.completed', meta: { ...meta, id: 'evt_4' } }
}

for await (const event of normalizeEveStream(recorded())) {
  console.log(event.type)
}
// start, text-start, text-delta, text-end, finish
```

## What this is doing

An eve agent is not an AI SDK agent. It is a compiled project with **durable,
checkpointed sessions**, running on its own nitro server, and its event stream is
newline-delimited JSON with a 28-variant union of its own. This package
translates that into the proxy's canonical events.

Notably, the translation needs **no new canonical event types**: a runtime this
structurally different fitting the existing union unchanged is the best evidence
the abstraction is drawn in the right place.

## Limits you should know before adopting it

**Caller-supplied tools are impossible.** eve's send payload has no `tools`
field, so a caller's tools can never reach the agent. Registering an eve source
with `toolMode: 'client'` **throws at construction** rather than silently
dropping them.

**Every request forks a fresh eve session.** eve's `POST /eve/v1/session` route
creates unconditionally — verified against 0.30.4, where supplying a continuation
token still produced a new session id. This costs a re-read of the transcript per
turn but is not a correctness problem, because OpenAI and Anthropic clients
resend the whole conversation anyway. Genuine session reuse is only available
in-process, through a channel.

**System prompts are demoted.** eve's real instructions are compiled from
`agent/instructions.md` at build time. An incoming system prompt is passed as
`clientContext`, which eve appends as *user-role* history — so it reaches the
model, but not as a system prompt.

**No Claude-Code-grade thinking blocks.** eve reasoning carries no Anthropic
signature, and the Anthropic surface's `signed-only` policy drops unsigned
blocks rather than forging them.

**Human-in-the-loop is disabled.** Sessions are created with
`mode: 'task'` and `capabilities: { requestInput: false }` — set on the raw HTTP
route, because eve's typed client cannot set either. A parked session would block
for seconds to days, which no completion API can express, so an
`input.requested` or `authorization.required` event becomes a typed failure
rather than a hang.

## Version pinning

Pinned to `eve >=0.30.0 <0.31.0`. eve is public beta with frequent minors and
documented breaking changes *inside* them, so the normaliser handles unknown
event types by ignoring them and the pin is deliberately tight.

## Testing against a real eve agent

Unit tests use event fixtures captured from a live agent. The end-to-end suite
needs a running server:

```sh
cd my-eve-project && bun x eve dev --no-ui   # ~20s to boot
EVE_BASE_URL=http://127.0.0.1:2000 bun run test:e2e
```
