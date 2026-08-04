# Contributing

```sh
bun install
bun run check       # typecheck + lint + docs + tests
```

Individually:

| Command | What it checks |
| --- | --- |
| `bun run typecheck` | Every package, at maximum strictness |
| `bun run lint` | Formatting and lint rules |
| `bun test` | Unit + integration. Real ports, real SDK clients, no mocks. |
| `bun run test:e2e` | Separate: needs real services (see each package README) |
| `bun run check:docs` | Every `ts` block in every package README must compile |
| `bun run smoke` | Boots each example workspace and issues one request per shape |

## Why `useLiteralKeys` is off

TypeScript's `noPropertyAccessFromIndexSignature` **requires** bracket access on
index-signature types — `process.env['PORT']`, not `process.env.PORT`. Biome's
`useLiteralKeys` forbids exactly that. The two rules directly contradict, and
TypeScript is the one enforcing real type safety, so the lint rule loses.

Where an index signature could be avoided entirely we did that instead — see
`packages/core/src/anthropic/ingest.ts`, which narrows blocks through their Zod
schemas rather than indexing into `Record<string, unknown>`.

## Testing rules

No mocking. Tests drive real servers on real ports, with the official `openai`
and `@anthropic-ai/sdk` clients as oracles. Determinism comes from
`@agent-proxy/testkit`, which is a real `LanguageModelV4` replaying a script —
the agent loop, tool execution, and stream assembly all run for real.

Unit/integration and E2E are separate commands and must stay that way.

## Stray `.d.ts` files under `src/`

`bun run build` leaves `.d.ts` files beside your sources. That is tsdown's
declaration pass running against TypeScript 7's experimental compiler API; the
real output still goes to `dist/`. They are gitignored, so they are harmless —
just do not be surprised by them, and never commit them.
