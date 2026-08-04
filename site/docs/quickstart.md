# Quickstart

## Install

```sh
bun add @agent-proxy/core ai @ai-sdk/openai
```

## Serve an agent

```ts
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'

const proxy = createAgentProxy({
  agents: {
    coder: {
      agent: new ToolLoopAgent({
        model: openai('gpt-5'),
        instructions: 'You are a terse coding assistant.',
        // Required: every OpenAI and Anthropic client puts the system prompt in
        // the message list, and this defaults to false.
        allowSystemInMessages: true,
      }),
      toolMode: 'server',
    },
  },
  authorize: 'public',
})

// idleTimeout: 0 — Bun's 10s default silently kills a slow stream.
Bun.serve({ port: 3000, fetch: proxy, idleTimeout: 0 })
```

That is the whole server.

## Talk to it

With the OpenAI SDK:

```ts
import OpenAI from 'openai'

const client = new OpenAI({ apiKey: 'unused', baseURL: 'http://localhost:3000/v1' })
const completion = await client.chat.completions.create({
  model: 'coder',
  messages: [{ role: 'user', content: 'what does this repo do?' }],
})
console.log(completion.choices[0]?.message.content)
```

With Claude Code, against the same server:

```sh
ANTHROPIC_BASE_URL=http://localhost:3000 ANTHROPIC_API_KEY=unused \
  claude -p "what does this repo do?"
```

With curl:

```sh
curl http://localhost:3000/v1/chat/completions \
  -H 'content-type: application/json' \
  -d '{"model":"coder","messages":[{"role":"user","content":"hi"}],"stream":true}'
```

## Add authentication

`authorize` is required, so it is a decision rather than an oversight. `'public'`
is a deliberate, greppable choice.

```ts
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'
import { openai } from '@ai-sdk/openai'

const proxy = createAgentProxy({
  agents: {
    coder: {
      agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }),
      toolMode: 'server',
    },
  },
  // Both header styles are accepted upstream: OpenAI clients send
  // `Authorization: Bearer`, Anthropic clients send `x-api-key`.
  authorize: (request) => {
    const key = request.headers.get('x-api-key') ??
      request.headers.get('authorization')?.replace('Bearer ', '')
    return key === process.env['API_KEY']
  },
})

Bun.serve({ port: 3000, fetch: proxy, idleTimeout: 0 })
```

## Let clients bring their own tools

For Cursor or Claude Code to run tools on *their* side, the caller's tools must
reach the agent — and `Agent.stream()` has no `tools` parameter. So pass a
factory and spread them in:

```ts
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'
import { openai } from '@ai-sdk/openai'

const proxy = createAgentProxy({
  agents: {
    editor: {
      toolMode: 'client',
      agent: ({ clientTools }) =>
        new ToolLoopAgent({
          model: openai('gpt-5'),
          tools: clientTools,
          allowSystemInMessages: true,
        }),
    },
  },
  authorize: 'public',
})

Bun.serve({ port: 3000, fetch: proxy, idleTimeout: 0 })
```

`clientTools` arrive already converted to AI SDK tools **without** an `execute`,
which is what makes the agent surface the call instead of running it.

## Next

- [How it works](./concepts.html) — the ideas worth understanding before going further
- [`@agent-proxy/core`](./core.html) — the full configuration reference
