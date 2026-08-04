# agent-proxy

Serve an agent as an API every client already speaks.

You build an agent with the [Vercel AI SDK](https://ai-sdk.dev) — or with
[eve](https://eve.dev). Every tool that talks to an LLM speaks OpenAI Chat
Completions or Anthropic Messages instead. This closes that gap.

```
                      ┌─────────────────────────┐
 Claude Code  ──┐     │                         │     ┌── AI SDK agent
 Cursor       ──┤     │      agent-proxy        │     │   (ToolLoopAgent)
 openai SDK   ──┼────▶│  one fetch handler      │────▶┤
 @anthropic   ──┤     │  three wire surfaces    │     └── eve agent
 LangChain    ──┘     │                         │         (durable sessions)
                      └─────────────────────────┘
```

## What you get

| Surface | Endpoint |
| --- | --- |
| OpenAI Chat Completions | `POST /v1/chat/completions` |
| Anthropic Messages | `POST /v1/messages` |
| OpenAI Responses | `POST /v1/responses` |
| Token counting | `POST /v1/messages/count_tokens` |
| Model discovery | `GET /v1/models` |

Streaming and non-streaming on all three. Non-streaming responses are produced by
*folding* the same event stream the streaming path renders incrementally, so the
two cannot disagree — a property test proves it.

## Why it is a fetch handler

`createAgentProxy` returns `(Request) => Promise<Response>`. That is already the
middleware signature for Bun, Deno, Hono, Next.js and Cloudflare, so there is
nothing to adapt. Only Node needs a bridge, and that is one function.

## Packages

| Package | Purpose |
| --- | --- |
| `@agent-proxy/core` | The proxy. All three surfaces. |
| `@agent-proxy/node` | `node:http` bridge |
| `@agent-proxy/eve` | Serve a Vercel eve agent through the same surfaces |
| `@agent-proxy/orbs` | `<thinking-orbs>` — an ambient agent-activity indicator |
| `@agent-proxy/testkit` | A real `LanguageModelV4` replaying scripts, for mock-free tests |

## Status

Everything documented here is implemented and covered by tests that run against
real ports with the official `openai` and `@anthropic-ai/sdk` clients as oracles.
Nothing is mocked.

Not yet done: tool calls on the Responses surface are omitted rather than
mis-encoded, and the eve integration is HTTP-only, so it forks a fresh session
per request.
