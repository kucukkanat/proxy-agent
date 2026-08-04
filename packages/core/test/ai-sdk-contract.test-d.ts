/**
 * Compile-time contract with `ai@7`.
 *
 * Every assertion here is a fact the proxy's design depends on. They are pinned
 * because the ai-sdk.dev docs are stale in several of these exact places (they
 * still document `ToolCallPart.args`; the shipped type is `input`), so the
 * shipped `.d.ts` is the only trustworthy source.
 *
 * If a future `ai` release breaks one of these, `bun run typecheck` fails here
 * with a pointer to the affected design decision rather than producing a subtly
 * malformed wire response at runtime.
 */
import type {
  Agent,
  AgentCallParameters,
  FinishReason,
  LanguageModelUsage,
  ModelMessage,
  TextStreamPart,
  ToolCallPart,
  ToolLoopAgent,
  ToolSet,
} from 'ai'

export type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false
export type Expect<T extends true> = T

// Self-test: proves the assertions below are not vacuously true. A structural
// `Equal` that collapsed to `true` would silently green-light this whole file.
export type _EqualDistinguishes = Expect<Equal<Equal<string, number>, false>>
export type _EqualMatches = Expect<Equal<Equal<string, string>, true>>
// Any/unknown must not be conflated — `noExplicitAny` is a lint rule, not a type guarantee.
export type _EqualRejectsAny = Expect<Equal<Equal<string, unknown>, false>>

// ─── `Agent` is an interface with a stable version tag ────────────────────────
// The proxy accepts anything structurally matching this, not just ToolLoopAgent.
export type _AgentIsV1 = Expect<Equal<Agent<never, ToolSet>['version'], 'agent-v1'>>
export type _AgentHasId = Expect<Equal<Agent<never, ToolSet>['id'], string | undefined>>
export type _AgentHasTools = Expect<Equal<Agent<never, ToolSet>['tools'], ToolSet>>

// ToolLoopAgent is the concrete class implementing it.
export type _ToolLoopAgentIsAgent = Expect<
  ToolLoopAgent<never, ToolSet> extends Agent<never, ToolSet> ? true : false
>

// ─── Call parameters carry NO per-call tools ──────────────────────────────────
// THE constraint the whole tool-mode design rests on: client tools cannot be
// injected into a prebuilt agent, so they must be present at construction
// (factory form) or merged via ToolLoopAgent's `prepareCall`.
// If this stops erroring, the SDK gained per-call tools and `toolMode: 'client'`
// could accept plain agent instances.
export const _noPerCallTools: AgentCallParameters<never, ToolSet> = {
  messages: [],
  // @ts-expect-error — AgentCallParameters accepts no `tools`.
  tools: {},
}

// `messages` and `prompt` are mutually exclusive.
// @ts-expect-error — `prompt` XOR `messages`; supplying both narrows `prompt` to `undefined`.
export const _noBothPromptAndMessages: AgentCallParameters<never, ToolSet> = {
  messages: [],
  prompt: 'hi',
}

// ─── Finish reasons ───────────────────────────────────────────────────────────
// At the `ai` level this is a plain string union. The `{unified, raw}` OBJECT
// shape is the provider-spec `LanguageModelV4FinishReason` and never reaches us.
export type _FinishReason = Expect<
  Equal<FinishReason, 'stop' | 'length' | 'content-filter' | 'tool-calls' | 'error' | 'other'>
>

// ─── Usage ────────────────────────────────────────────────────────────────────
// Every count is `number | undefined`, while both wire formats require non-null
// numbers. `usage.ts` is the only module allowed to name these fields.
export type _UsageKeys = Expect<
  Equal<
    keyof LanguageModelUsage,
    | 'inputTokens'
    | 'inputTokenDetails'
    | 'outputTokens'
    | 'outputTokenDetails'
    | 'totalTokens'
    | 'raw'
  >
>
export type _InputTokensOptional = Expect<
  Equal<LanguageModelUsage['inputTokens'], number | undefined>
>
export type _CacheDetailKeys = Expect<
  Equal<
    keyof LanguageModelUsage['inputTokenDetails'],
    'noCacheTokens' | 'cacheReadTokens' | 'cacheWriteTokens'
  >
>

// ─── Tool call parts use `input`, not `args` ──────────────────────────────────
export type _ToolCallPartInput = Expect<Equal<ToolCallPart['input'], unknown>>
export type _ToolCallPartHasNoArgs = Expect<'args' extends keyof ToolCallPart ? false : true>

// ─── Stream parts we translate ────────────────────────────────────────────────
type ToolInputStart = Extract<TextStreamPart<ToolSet>, { type: 'tool-input-start' }>
type ToolInputDelta = Extract<TextStreamPart<ToolSet>, { type: 'tool-input-delta' }>
type TextDelta = Extract<TextStreamPart<ToolSet>, { type: 'text-delta' }>

// `tool-input-start.id` IS the toolCallId — the SDK's own `toUIMessageChunk`
// maps it straight to `toolCallId`, so fragments correlate by identity and no
// name-plus-arrival-order heuristic is needed.
export type _ToolInputStartId = Expect<Equal<ToolInputStart['id'], string>>
export type _ToolInputStartName = Expect<Equal<ToolInputStart['toolName'], string>>
export type _ToolInputDeltaShape = Expect<Equal<ToolInputDelta['delta'], string>>

// TextStreamPart carries `text` on text-delta. UIMessageChunk — a DIFFERENT
// union sharing tag names — carries `delta`. Building against the wrong one
// silently emits empty text.
export type _TextDeltaField = Expect<Equal<TextDelta['text'], string>>

// ─── Model messages ───────────────────────────────────────────────────────────
export type _ModelMessageRoles = Expect<
  Equal<ModelMessage['role'], 'system' | 'user' | 'assistant' | 'tool'>
>
