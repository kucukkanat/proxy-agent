# How it works

Four ideas explain most of the design. Each was forced by something that turned
out to be true about the SDKs or the wire formats, not chosen for elegance.

## One canonical event stream

The AI SDK's `TextStreamPart` has 26 variants, carrying concerns no wire format
expresses — sandboxes, approvals, raw provider frames. Translating that directly
into three surfaces would mean re-deriving the same reductions three times.

So it is normalised **once** into a small canonical `ProxyEvent` union, and each
surface renders that. The normaliser is an exhaustive `switch` with `assertNever`,
so a new SDK variant becomes a compile error in exactly one file rather than a
silently dropped frame.

The strongest evidence this line is drawn correctly: adding eve — a runtime with
durable sessions, its own 28-variant event union, and NDJSON on the wire —
required **no new canonical variants**.

## Non-streaming is a fold

There is one code path. `stream: false` runs the same events through a fold and
renders the result. The shared pieces — finish-reason mapping, usage conversion —
live in modules both paths import, so they cannot drift, and a property test
asserts that concatenated deltas equal the collected body.

## Tool modes are explicit, and hybrid is forbidden

Every agent must declare `toolMode: 'server'` or `'client'`. There is no default,
because the choice is not cosmetic.

Mixing server- and client-executed tools is **incoherent** on a stateless
protocol. Suppose the agent runs `search_docs` internally, then emits a client
tool call. The client replays only the history it can see:
`[user, assistant(toolcall), tool(result)]`. The `search_docs` round never
existed on the wire. The next turn starts blind to work already done —
re-running tools, burning tokens, contradicting itself. It degrades silently and
non-deterministically, which is the worst failure shape there is.

The two modes are the two configurations that are actually sound.

**Client mode** works because of a documented AI SDK loop-exit condition: a tool
with no `execute` function halts the loop. Register the caller's tools without an
executor and the agent surfaces the call instead of running it — which is exactly
`finish_reason: "tool_calls"`. No interception, no proxy logic.

That is also why client mode needs a **factory**: `Agent.stream()` has no `tools`
parameter, so the caller's tools must be present when the agent is *constructed*.

## Failures are never successes

A failed run must never look like a successful one. This is more work than it
sounds, because the SDK does not throw: an agent failure arrives as an `error`
stream part, `text` resolves to `""`, `finishReason` becomes `'other'`, and **no
`finish` part is emitted at all**. A proxy that only wraps the agent call in
try/catch sees a clean success and returns 200 with empty content.

So:

- `error` and `other` never map to a finish reason. They become an error frame.
- `finishReason: 'tool-calls'` with **no** surfaced tool call is step-budget
  exhaustion, not a tool call. It is reported as `length` / `max_tokens`, because
  `tool_calls` with an empty array hangs client agent loops.
- Once headers are sent the status cannot change, so a mid-stream failure travels
  in-band — and **without** a terminator, since `[DONE]` after an error makes the
  OpenAI SDK skip the error entirely.

## The conformance details that actually bite

A partial list, all pinned by tests:

- `created` is epoch **seconds**. A millisecond value renders as the year 57000.
- `content`, `refusal` and `logprobs` must be explicit `null`, never omitted.
- OpenAI tool-call fragments: exactly one carries `id` and `name`; every later one
  carries `index` and an `arguments` substring only. Re-sending the id breaks
  accumulation.
- Anthropic block indices are a **state machine**, not a counter — one block open
  at a time, contiguous from zero. And they are a different index space from
  OpenAI's `tool_calls[].index`, which counts only tool calls.
- Anthropic `system` arrays must survive **per block**. Joining them defeats
  Claude Code's positional attribution strip and changes the prompt-cache key.
- `citations` is nullable but *required* on Anthropic response text blocks.
- OpenAI's `prompt_tokens` **includes** cached tokens; Anthropic's `input_tokens`
  **excludes** them.
- Bun's default `idleTimeout: 10` silently kills a quiet SSE stream, so
  heartbeats are on by default.
- Deno fires `request.signal`'s abort on *successful* completion, so "client left"
  can never be inferred from `signal.aborted` alone.

## Testing without mocks

`@agent-proxy/testkit` is a real `LanguageModelV4` that replays a script. Tests
drive a real `ToolLoopAgent` over it, against a real server on a real port, with
the official `openai` and `@anthropic-ai/sdk` clients as oracles. The agent loop,
tool execution and stream assembly all run for real; only the network is replaced.

That is what makes claims like "a complete two-turn client-side tool loop works"
verifiable rather than aspirational.
