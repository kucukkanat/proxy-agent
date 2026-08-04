# @agent-proxy/testkit

A **real** `LanguageModelV4` that replays a script.

This exists so a test suite can obey a strict no-mocking rule. Tests drive a real
`ToolLoopAgent` over a real provider implementation — the agent's own loop, step
accounting, tool execution and stream assembly all run for real. Only the network
is replaced, by a deterministic script.

```sh
bun add -D @agent-proxy/testkit
```

Every example below is a complete file, verified to compile by
`bun run check:docs`.

## Streaming text

```ts
import { scriptedModel } from '@agent-proxy/testkit'
import { ToolLoopAgent } from 'ai'

const model = scriptedModel({
  steps: [
    {
      // `chunks: 3` splits the text across three `text-delta` parts.
      parts: [{ type: 'text', text: 'hello world', chunks: 3 }],
      usage: { inputTokens: 11, outputTokens: 2 },
    },
  ],
})

const agent = new ToolLoopAgent({ model })
const result = await agent.stream({ messages: [{ role: 'user', content: 'hi' }] })

console.log(await result.text) // 'hello world'
console.log((await result.usage).inputTokens) // 11
console.log(model.calls.length) // 1 — every call the agent made is recorded
```

Fragmentation is a first-class test input: a consumer that mishandles chunk
boundaries only fails on *some* splits, so being able to vary them is the point.

## A client-side tool: no `execute` halts the loop

A tool without an `execute` function is a documented loop-exit condition. This is
how a caller's tools get surfaced back to them rather than run on the server.

```ts
import { scriptedModel } from '@agent-proxy/testkit'
import { jsonSchema, ToolLoopAgent, tool } from 'ai'

const model = scriptedModel({
  steps: [
    {
      parts: [
        { type: 'tool-call', toolCallId: 'call_1', toolName: 'read', input: { path: 'a.ts' } },
      ],
    },
  ],
})

const agent = new ToolLoopAgent({
  model,
  tools: {
    read: tool({
      inputSchema: jsonSchema<{ path: string }>({
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      }),
      // No `execute` — the agent surfaces the call instead of running it.
    }),
  },
})

const result = await agent.stream({ messages: [{ role: 'user', content: 'read a.ts' }] })

console.log(await result.finishReason) // 'tool-calls'
console.log((await result.toolCalls)[0]?.input) // { path: 'a.ts' }
console.log(model.calls.length) // 1 — the loop stopped rather than continuing
```

Give the tool an `execute` and the same script needs a second step, because the
loop continues with the tool result:

```ts
import { scriptedModel } from '@agent-proxy/testkit'
import { jsonSchema, ToolLoopAgent, tool } from 'ai'

// One ScriptedStep per model call. Running out THROWS rather than repeating the
// last one, so "the agent stepped more times than expected" is a clear error
// instead of a hang.
const model = scriptedModel({
  steps: [
    {
      parts: [
        { type: 'tool-call', toolCallId: 'call_1', toolName: 'read', input: { path: 'a.ts' } },
      ],
    },
    { parts: [{ type: 'text', text: 'the file says hi' }] },
  ],
})

const agent = new ToolLoopAgent({
  model,
  tools: {
    read: tool({
      inputSchema: jsonSchema<{ path: string }>({
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      }),
      execute: ({ path }) => `contents of ${path}`,
    }),
  },
})

const result = await agent.stream({ messages: [{ role: 'user', content: 'read a.ts' }] })

console.log(await result.text) // 'the file says hi'
console.log(model.calls.length) // 2
```

## Fragmenting tool arguments

`chunks` accepts a count, or explicit fragments. Explicit fragments are validated
at construction: if they do not concatenate to `JSON.stringify(input)`, you get
an error on the line that defined the script rather than a confusing read failure
several layers away.

```ts
import { scriptedModel } from '@agent-proxy/testkit'

const model = scriptedModel({
  steps: [
    {
      parts: [
        {
          type: 'tool-call',
          toolCallId: 'call_1',
          toolName: 'read',
          input: { path: 'a.ts' },
          chunks: ['{"path"', ':"a.ts"}'], // must reassemble exactly
        },
      ],
    },
  ],
})

console.log(model.modelId) // 'scripted'

// This one throws immediately — the fragments say "WRONG", the input says "a.ts".
try {
  scriptedModel({
    steps: [
      {
        parts: [
          {
            type: 'tool-call',
            toolCallId: 'call_1',
            toolName: 'read',
            input: { path: 'a.ts' },
            chunks: ['{"path"', ':"WRONG"}'],
          },
        ],
      },
    ],
  })
} catch (error) {
  console.log((error as Error).message) // fragments concatenate to ...
}
```

## Reasoning, signatures, and slow streams

Anthropic surfaces thinking-block signatures as a zero-length delta carrying
`providerMetadata.anthropic.signature`. `signature` reproduces that exactly, so
signed-reasoning round-trips can be tested without a live provider. `delayMs`
inserts a pause between parts, for exercising heartbeats and idle timeouts.

```ts
import { scriptedModel } from '@agent-proxy/testkit'
import { ToolLoopAgent } from 'ai'

const model = scriptedModel({
  steps: [
    {
      parts: [
        { type: 'reasoning', text: 'let me think', chunks: 2, signature: 'sig_abc' },
        { type: 'text', text: 'the answer' },
      ],
    },
  ],
  delayMs: 50,
})

const agent = new ToolLoopAgent({ model })
const result = await agent.stream({ messages: [{ role: 'user', content: 'hi' }] })

for await (const part of result.fullStream) {
  if (part.type === 'reasoning-delta') console.log('reasoning:', part.text)
  if (part.type === 'text-delta') console.log('text:', part.text)
}
```

## Driving a whole proxy from a script

The combination this package exists for — a real server, a real agent, a real
HTTP client, and nothing mocked:

```ts
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'
import { scriptedModel } from '@agent-proxy/testkit'

const proxy = createAgentProxy({
  agents: {
    // A FACTORY, so each request gets a fresh model. A single shared instance
    // would be exhausted after the first request.
    coder: {
      agent: () =>
        new ToolLoopAgent({
          model: scriptedModel({ steps: [{ parts: [{ type: 'text', text: 'hi', chunks: 2 }] }] }),
          allowSystemInMessages: true,
        }),
      toolMode: 'server',
    },
  },
  authorize: 'public',
})

const server = Bun.serve({ port: 0, fetch: proxy, idleTimeout: 0 })

const response = await fetch(`${server.url.origin}/v1/chat/completions`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ model: 'coder', messages: [{ role: 'user', content: 'hi' }] }),
})

console.log(await response.json())
server.stop(true)
```

## API

| Export | Purpose |
| --- | --- |
| `scriptedModel(options)` | Builds the model. Returns a `LanguageModelV4` plus a `calls` array. |
| `ScriptedPart` | `text` \| `reasoning` \| `tool-call` \| `error` |
| `ScriptedStep` | `{ parts, finishReason?, usage? }` — one model call |
| `splitInto(value, count)` | The chunking helper, exported for building fixtures |

`finishReason` defaults to `tool-calls` when a step contains a tool call, else
`stop`. Every `usage` field you omit is reported as `undefined` — which is what
real providers do, and what consumers must handle.
