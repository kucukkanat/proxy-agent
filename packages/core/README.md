# @agent-proxy/core

Serve an AI SDK agent as an OpenAI- and Anthropic-compatible API.

`createAgentProxy` returns a plain fetch handler — `(Request) => Promise<Response>` —
so it *is* the middleware. There is nothing else to wire up.

```sh
bun add @agent-proxy/core ai @ai-sdk/openai
```

Every example below is a complete file, verified to compile by
`bun run check:docs`.

## Standalone server

```ts
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'

const coder = new ToolLoopAgent({
  model: openai('gpt-5'),
  instructions: 'You are a terse coding assistant.',
  // Required behind the proxy: every OpenAI and Anthropic client puts the
  // system prompt in the message list, and this defaults to false.
  allowSystemInMessages: true,
})

const proxy = createAgentProxy({
  agents: {
    coder: { agent: coder, toolMode: 'server' },
  },
  authorize: (request) =>
    request.headers.get('authorization') === `Bearer ${process.env['API_KEY']}`,
})

// `idleTimeout: 0` — Bun's 10s default silently kills a stream that thinks for
// longer than that before its first token.
Bun.serve({ port: 3000, fetch: proxy, idleTimeout: 0 })
console.log('listening on http://localhost:3000')
```

Any OpenAI client now works against it:

```ts
import OpenAI from 'openai'

const client = new OpenAI({
  apiKey: process.env['API_KEY'] ?? '',
  baseURL: 'http://localhost:3000/v1',
})

const stream = await client.chat.completions.create({
  model: 'coder',
  messages: [{ role: 'user', content: 'explain this repo' }],
  stream: true,
})

for await (const chunk of stream) {
  process.stdout.write(chunk.choices[0]?.delta?.content ?? '')
}
```

…and so does any Anthropic client, against the same server:

```ts
import Anthropic from '@anthropic-ai/sdk'

const client = new Anthropic({
  apiKey: process.env['API_KEY'] ?? '',
  baseURL: 'http://localhost:3000',
})

const message = await client.messages.create({
  model: 'coder',
  max_tokens: 1024,
  messages: [{ role: 'user', content: 'explain this repo' }],
})

console.log(message.content)
```

## `allowSystemInMessages` is not optional

The one thing that will bite you. `ToolLoopAgent` defaults it to `false`, and
then `streamText` throws `InvalidPromptError` the moment a system message appears
in `messages` — which is where *every* OpenAI and Anthropic client puts the
system prompt. Untreated, almost every real request fails.

So set it, on whatever agent you build:

```ts
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'

const proxy = createAgentProxy({
  agents: {
    coder: {
      agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }),
      toolMode: 'server',
    },
  },
  authorize: 'public',
})

Bun.serve({ port: 3000, fetch: proxy, idleTimeout: 0 })
```

This package deliberately does **not** ship a `proxyAgent()` constructor for
that. Wrapping one boolean would put agent construction — and a value-level
`ToolLoopAgent` import — inside a package whose only job is translating HTTP,
and it would tie this package's public API to `ToolLoopAgentSettings`. You
already have a perfectly good constructor; use it.

What the proxy does instead is **detect this specific failure and name the fix**,
so a missing flag costs you one clear error rather than a confusing one.

## Mounting into an existing server

A fetch handler is already the right shape almost everywhere. Hono:

```ts
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'
import { Hono } from 'hono'

const proxy = createAgentProxy({
  agents: { coder: { agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }), toolMode: 'server' } },
  authorize: 'public',
})

const app = new Hono()

app.get('/', (c) => c.text('This app also serves an OpenAI-compatible API at /v1'))

// `app.all`, NOT `app.mount()` — mount rewrites the path, stripping the prefix
// before the handler sees it, so the proxy would receive `/chat/completions`.
app.all('/v1/*', (c) => proxy(c.req.raw))
app.all('/agents/*', (c) => proxy(c.req.raw))

export default { fetch: app.fetch, port: 3000, idleTimeout: 0 }
```

Next.js App Router, at `app/v1/[...path]/route.ts`:

```ts
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'

const proxy = createAgentProxy({
  agents: { coder: { agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }), toolMode: 'server' } },
  authorize: 'public',
})

export const POST = proxy
export const GET = proxy
```

Bun or Deno, via the `./serve` subpath:

```ts
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'
import { serve } from '@agent-proxy/core/serve'

const proxy = createAgentProxy({
  agents: { coder: { agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }), toolMode: 'server' } },
  authorize: 'public',
})

const server = serve(proxy, { port: 3000 })
console.log(`listening on ${server.url}`)
```

For Node, see [`@agent-proxy/node`](../node).

## Tool modes

Every agent must declare one. The choice is not cosmetic: mixing server- and
client-executed tools is incoherent on a stateless protocol, because server-side
tool rounds never reach the client, so the transcript it replays on the next turn
is missing work that already happened.

| Mode | Behaviour |
| --- | --- |
| `'server'` | The agent runs its own tools. Client-supplied `tools` are ignored, with a warning. |
| `'client'` | The caller's tools only; the agent surfaces calls for the caller to run. |

`'client'` mode needs the caller's tools present when the agent is *built*,
because `Agent.stream()` has no `tools` parameter to inject them through. So pass
a **factory** and spread them in — this is what makes Cursor and Claude Code work:

```ts
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'

const proxy = createAgentProxy({
  agents: {
    editor: {
      toolMode: 'client',
      // `clientTools` are already converted to AI SDK tools WITHOUT `execute`,
      // which is what makes the agent surface the call instead of running it.
      agent: ({ clientTools }) => new ToolLoopAgent({ model: openai('gpt-5'), tools: clientTools, allowSystemInMessages: true }),
    },
  },
  authorize: 'public',
})

Bun.serve({ port: 3000, fetch: proxy, idleTimeout: 0 })
```

Registering a prebuilt agent that already owns tools in `'client'` mode throws at
construction, rather than misbehaving at request time.

## Routing

The request's `model` field selects the agent. `model` is an opaque string in
both specs, so this is exactly how every OpenAI-compatible provider works.

```ts
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'

const proxy = createAgentProxy({
  agents: {
    coder: {
      agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }),
      toolMode: 'server',
      // Extra `model` strings that route here, for clients with a fixed id.
      aliases: ['gpt-4o', 'claude-sonnet-4-5-20250929'],
      displayName: 'Coder',
    },
    researcher: {
      agent: new ToolLoopAgent({ model: openai('gpt-5-mini'), allowSystemInMessages: true }),
      toolMode: 'server',
    },
  },
  authorize: 'public',
})

Bun.serve({ port: 3000, fetch: proxy, idleTimeout: 0 })
```

Resolution order:

1. **Path prefix** — `POST /agents/coder/v1/messages`. Wins outright, ignoring
   `model`. The escape hatch for clients whose model id you cannot change.
2. **`model` matching an agent id**, then **`model` matching an alias**.
3. Otherwise a real `404` (`model_not_found`), never a silent fallback.

`GET /v1/models` is generated from the registry. Anthropic clients see ids
advertised as `claude-<id>`, because Claude Code discards any model whose id does
not begin with `claude` or `anthropic` — routing accepts both forms.

## Surfaces

| Endpoint | Notes |
| --- | --- |
| `POST /v1/chat/completions` | Streaming and non-streaming |
| `POST /v1/messages` | Anthropic Messages, incl. `?beta=true`, `system` arrays, thinking blocks |
| `POST /v1/messages/count_tokens` | Only when `countTokens` is configured; 404 otherwise, which is safe |
| `POST /v1/responses` | OpenAI Responses, incl. `store` / `previous_response_id` |
| `GET /v1/models` | Generated from the registry, in whichever envelope the client expects |

Non-streaming responses are produced by *folding* the same event stream the
streaming path renders incrementally, so the two cannot disagree.

## Config

Everything optional, with its default, in one runnable file:

```ts
import { openai } from '@ai-sdk/openai'
import { createAgentProxy, memoryResponseStore } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'

const proxy = createAgentProxy({
  agents: { coder: { agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }), toolMode: 'server' } },

  // Required, so it is a decision rather than an oversight. `'public'` is a
  // deliberate, greppable choice.
  authorize: 'public',

  basePath: '/v1', // endpoint prefix
  agentPathPrefix: '/agents', // also serves {prefix}/{agentId}{basePath}/*
  heartbeatMs: 5_000, // SSE keepalive; stay under Bun's 10s idleTimeout
  timeoutMs: 600_000, // aborts the agent when the turn overruns
  warningsInBody: true, // also emit warnings as a body field, not only a header

  // Backs /v1/responses. In-memory is per-process: a multi-process deployment
  // needs a shared store or `previous_response_id` will miss.
  responseStore: memoryResponseStore({ maxEntries: 1000 }),

  // Omit and `count_tokens` returns 404 — which is safe, because clients then
  // estimate locally. Returning a wrong shape is worse.
  countTokens: ({ messages }) => messages.length * 100,

  onWarning: (warning) => console.warn(warning.kind),
})

Bun.serve({ port: 3000, fetch: proxy, idleTimeout: 0 })
```

## Other packages

- **Node** — `toNodeHandler` from [`@agent-proxy/node`](../node)
- **eve agents** — `fromEveHttp` from [`@agent-proxy/eve`](../eve)
- **Tests** — `scriptedModel` from [`@agent-proxy/testkit`](../testkit)

## Contributing

```sh
bun install
bun run typecheck   # all packages, maximum strictness
bun run lint        # biome
bun test            # unit + integration, no mocks
bun run test:e2e    # separate: needs real services
bun run check:docs  # every README example must compile
```
