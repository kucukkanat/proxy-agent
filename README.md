<div align="center">

# agent-proxy

**Your agent, every client's API.**

Plug in an agent built with the [Vercel AI SDK](https://ai-sdk.dev) — or with
[eve](https://eve.dev) — and serve it as OpenAI Chat Completions, Anthropic
Messages, and the OpenAI Responses API.

[Docs](https://kucukkanat.github.io/proxy-agent/) ·
[Quickstart](https://kucukkanat.github.io/proxy-agent/docs/quickstart.html) ·
[How it works](https://kucukkanat.github.io/proxy-agent/docs/concepts.html)

</div>

---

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
  authorize: 'public',
})

Bun.serve({ fetch: proxy, idleTimeout: 0 })
```

Claude Code, Cursor, and the official SDKs now work against it:

```sh
ANTHROPIC_BASE_URL=http://localhost:3000 claude -p "explain this repo"
OPENAI_BASE_URL=http://localhost:3000/v1  # cursor, aider, LangChain, …
```

`createAgentProxy` returns `(Request) => Promise<Response>` — it already *is* the
middleware for Bun, Deno, Hono, Next.js and Cloudflare. Only Node needs a bridge.

## Packages

| Package | Purpose |
| --- | --- |
| [`@agent-proxy/core`](packages/core) | The proxy. All three wire surfaces. |
| [`@agent-proxy/node`](packages/node) | `node:http` bridge |
| [`@agent-proxy/eve`](packages/eve) | Serve a Vercel eve agent through the same surfaces |
| [`@agent-proxy/orbs`](packages/orbs) | `<thinking-orbs>` — an ambient agent-activity indicator |
| [`@agent-proxy/testkit`](packages/testkit) | A real `LanguageModelV4` replaying scripts, for mock-free tests |

## Surfaces

| Endpoint | |
| --- | --- |
| `POST /v1/chat/completions` | OpenAI Chat Completions, streaming and not |
| `POST /v1/messages` | Anthropic Messages, incl. `?beta=true`, `system` arrays, thinking blocks |
| `POST /v1/responses` | OpenAI Responses, incl. `store` / `previous_response_id` |
| `POST /v1/messages/count_tokens` | Optional; 404 when unconfigured, which is safe |
| `GET /v1/models` | Generated from your agent registry |

## Development

```sh
bun install
bun run check   # typecheck + lint + docs + tests
bun run site    # build the docs site into site/dist
```

Nothing is mocked. Tests run real servers on real ports with the official
`openai` and `@anthropic-ai/sdk` clients as oracles; determinism comes from a
real `LanguageModelV4` that replays scripts. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
