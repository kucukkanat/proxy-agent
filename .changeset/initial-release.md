---
"@agent-proxy/core": minor
"@agent-proxy/node": minor
"@agent-proxy/testkit": minor
"@agent-proxy/eve": minor
---

Serve AI SDK agents as OpenAI- and Anthropic-compatible APIs.

- `createAgentProxy` returns a plain fetch handler, so it mounts on Bun, Deno,
  Hono, Node and Next.js without an adapter.
- OpenAI Chat Completions and Anthropic Messages, streaming and non-streaming.
- Two explicit tool modes: `'server'` (the agent owns its tools) and `'client'`
  (the caller's tools only, surfaced back for the caller to execute).
- Agent routing by `model`, by alias, or by a per-agent path prefix.
- eve agents served through the same surfaces via `@agent-proxy/eve`.
