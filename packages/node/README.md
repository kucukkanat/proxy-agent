# @agent-proxy/node

Mount an [`@agent-proxy/core`](../core) fetch handler on `node:http`.

Bun, Deno, Hono, Next.js and Cloudflare all take a fetch handler directly — only
Node needs a bridge.

```sh
bun add @agent-proxy/core @agent-proxy/node ai @ai-sdk/openai
```

Every example below is a complete file, verified to compile by
`bun run check:docs`.

## A Node server

```ts
import { createServer } from 'node:http'
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'
import { toNodeHandler } from '@agent-proxy/node'

const proxy = createAgentProxy({
  agents: {
    coder: { agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }), toolMode: 'server' },
  },
  authorize: 'public',
})

createServer(toNodeHandler(proxy)).listen(3000, () => {
  console.log('listening on http://localhost:3000')
})
```

## Alongside your existing routes

The bridge returns an ordinary Node request listener, so you can dispatch to it
for the API paths and keep serving everything else yourself:

```ts
import { createServer } from 'node:http'
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'
import { toNodeHandler } from '@agent-proxy/node'

const handler = toNodeHandler(
  createAgentProxy({
    agents: { coder: { agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }), toolMode: 'server' } },
    authorize: 'public',
  }),
)

createServer((request, response) => {
  const path = request.url ?? '/'
  if (path.startsWith('/v1/') || path.startsWith('/agents/')) {
    handler(request, response)
    return
  }
  response.writeHead(200, { 'content-type': 'text/plain' })
  response.end('This app also serves an OpenAI-compatible API at /v1')
}).listen(3000)
```

## Behind a proxy that objects to chunked encoding

`chunkedStreaming` is on by default and should stay on unless something upstream
rejects the header:

```ts
import { createServer } from 'node:http'
import { openai } from '@ai-sdk/openai'
import { createAgentProxy } from '@agent-proxy/core'
import { ToolLoopAgent } from 'ai'
import { toNodeHandler } from '@agent-proxy/node'

const proxy = createAgentProxy({
  agents: { coder: { agent: new ToolLoopAgent({ model: openai('gpt-5'), allowSystemInMessages: true }), toolMode: 'server' } },
  authorize: 'public',
})

createServer(toNodeHandler(proxy, { chunkedStreaming: false })).listen(3000)
```

## What it handles for you

**SSE actually streams.** `@hono/node-server` buffers small event-stream bodies
and adds a `Content-Length`, which stalls streaming and causes HTTP/2
`PROTOCOL_ERROR`. This sets `transfer-encoding: chunked` — but *only* on
`text/event-stream` responses, and *only* on HTTP/1.1, since that header is
illegal on HTTP/2. Applying it to ordinary JSON responses produces a malformed
response, which is a mistake worth not making twice.

**No global patching.** Passes `overrideGlobalObjects: false`, so your process's
`Request`/`Response` globals are left alone.

## Options

| Option | Default | Purpose |
| --- | --- | --- |
| `chunkedStreaming` | `true` | Set `transfer-encoding: chunked` on SSE responses over HTTP/1.1 |
