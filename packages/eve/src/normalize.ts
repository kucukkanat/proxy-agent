import type { ProxyEvent } from '@agent-proxy/core'
import type { FinishReason, LanguageModelUsage } from 'ai'
import { type EveStreamEvent, type EveUsage, isTurnBoundary } from './events'

/**
 * eve's usage is per-model-call on `step.completed`, with no turn-level
 * aggregate, so it has to be summed. Verified on a live agent: `inputTokens`
 * INCLUDES cache reads, so the Anthropic conversion's subtraction in
 * `turn/usage.ts` is correct and does not double-subtract.
 */
class UsageTotal {
  private input = 0
  private output = 0
  private cacheRead = 0
  private cacheWrite = 0
  private seen = false

  add(usage: EveUsage | undefined): void {
    if (usage === undefined) return
    this.seen = true
    this.input += usage.inputTokens ?? 0
    this.output += usage.outputTokens ?? 0
    this.cacheRead += usage.cacheReadTokens ?? 0
    this.cacheWrite += usage.cacheWriteTokens ?? 0
  }

  toLanguageModelUsage(): LanguageModelUsage {
    const undef = {
      noCacheTokens: undefined,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    }
    if (!this.seen) {
      return {
        inputTokens: undefined,
        inputTokenDetails: undef,
        outputTokens: undefined,
        outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
        totalTokens: undefined,
      }
    }
    return {
      inputTokens: this.input,
      inputTokenDetails: {
        noCacheTokens: Math.max(0, this.input - this.cacheRead - this.cacheWrite),
        cacheReadTokens: this.cacheRead,
        cacheWriteTokens: this.cacheWrite,
      },
      outputTokens: this.output,
      outputTokenDetails: { textTokens: this.output, reasoningTokens: undefined },
      totalTokens: this.input + this.output,
    }
  }
}

const finishReasonOf = (reason: string | undefined): FinishReason => {
  switch (reason) {
    case 'stop':
    case 'length':
    case 'content-filter':
    case 'tool-calls':
    case 'error':
    case 'other':
      return reason
    default:
      return 'stop'
  }
}

const describe = (error: unknown): string =>
  error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : error === undefined
        ? 'The eve agent run failed.'
        : JSON.stringify(error)

export interface NormalizeOptions {
  /** Emitted once when reasoning is seen, since eve reasoning carries no signature. */
  readonly onUnsignedReasoning?: () => void
}

/**
 * `MessageStreamEvent` -> `ProxyEvent`.
 *
 * Requires **no new canonical variants**, which is the strongest evidence the
 * `ProxyEvent` union is right: a structurally different runtime — durable
 * sessions, its own 28-variant union, NDJSON on the wire — fits without
 * extension.
 */
export async function* normalizeEveStream(
  events: AsyncIterable<EveStreamEvent>,
  options: NormalizeOptions = {},
): AsyncIterable<ProxyEvent> {
  const usage = new UsageTotal()
  // Retried durable steps re-emit under NEW meta ids, so this only catches
  // reconnect/rewind duplication. Content-level dedupe is impossible.
  const seen = new Set<string>()

  let textId = 0
  let textOpen = false
  let reasoningOpen = false
  let finishReason: FinishReason = 'stop'
  let warnedUnsigned = false
  let failure: string | undefined
  let started = false

  const closeText = function* (): Generator<ProxyEvent> {
    if (!textOpen) return
    textOpen = false
    yield { type: 'text-end', id: `text-${textId}` }
  }

  for await (const event of events) {
    if (seen.has(event.meta.id)) continue
    seen.add(event.meta.id)

    switch (event.type) {
      case 'session.started':
        started = true
        yield { type: 'start' }
        break

      case 'message.appended': {
        const data = event.data as { messageDelta?: string }
        const delta = data.messageDelta ?? ''
        if (delta.length === 0) break
        if (!textOpen) {
          textOpen = true
          textId += 1
          yield { type: 'text-start', id: `text-${textId}` }
        }
        yield { type: 'text-delta', id: `text-${textId}`, text: delta }
        break
      }

      // NOT a turn boundary: interim narration before a tool call is flushed
      // this way, so a turn can emit several. It only closes the open block.
      case 'message.completed':
        yield* closeText()
        break

      case 'reasoning.appended': {
        const data = event.data as { reasoningDelta?: string; messageDelta?: string }
        const delta = data.reasoningDelta ?? data.messageDelta ?? ''
        if (delta.length === 0) break
        if (!reasoningOpen) {
          reasoningOpen = true
          yield { type: 'reasoning-start', id: 'reasoning-0' }
        }
        if (!warnedUnsigned) {
          warnedUnsigned = true
          options.onUnsignedReasoning?.()
        }
        // eve carries no Anthropic signature, so `signature` is always undefined
        // and the surface's signed-only policy drops the block. eve agents
        // therefore cannot produce Claude-Code-grade thinking blocks.
        yield { type: 'reasoning-delta', id: 'reasoning-0', text: delta, signature: undefined }
        break
      }

      case 'reasoning.completed':
        if (reasoningOpen) {
          reasoningOpen = false
          yield { type: 'reasoning-end', id: 'reasoning-0' }
        }
        break

      case 'step.completed': {
        const data = event.data as { finishReason?: string; usage?: EveUsage }
        usage.add(data.usage)
        finishReason = finishReasonOf(data.finishReason)
        break
      }

      case 'actions.requested': {
        const data = event.data as {
          actions?: readonly { id?: string; name?: string; input?: unknown }[]
        }
        yield* closeText()
        for (const [index, action] of (data.actions ?? []).entries()) {
          yield {
            type: 'tool-call',
            id: action.id ?? `call_${index}`,
            toolName: action.name ?? '',
            input: action.input,
          }
        }
        break
      }

      case 'authorization.required': {
        const data = event.data as { connection?: string; url?: string }
        failure =
          `The eve agent requires authorization for "${data.connection ?? 'a connection'}"` +
          `${data.url === undefined ? '' : ` at ${data.url}`}. ` +
          'A completion API cannot carry an authorization challenge.'
        break
      }

      // A parked session would block for seconds to days; a completion API has
      // no way to express that, so it is a failure rather than a hang.
      case 'input.requested':
        failure =
          'The eve agent asked a follow-up question, which a completion API cannot answer. ' +
          'Create sessions with capabilities: { requestInput: false }.'
        break

      case 'session.failed':
      case 'step.failed':
      case 'turn.failed': {
        const data = event.data as { error?: unknown } | undefined
        failure = describe(data?.error)
        break
      }

      default:
        break
    }

    if (isTurnBoundary(event)) {
      yield* closeText()
      if (reasoningOpen) yield { type: 'reasoning-end', id: 'reasoning-0' }
      if (failure !== undefined) {
        yield { type: 'error', failure: { kind: 'agent-failed', message: failure } }
        return
      }
      yield { type: 'finish', finishReason, usage: usage.toLanguageModelUsage() }
      return
    }
  }

  // The stream ended without a boundary event — a dropped connection, or a
  // server that went away mid-turn. Never reported as a clean finish.
  if (started) {
    yield* closeText()
    yield {
      type: 'error',
      failure: {
        kind: 'agent-failed',
        message: failure ?? 'The eve event stream ended before the turn completed.',
      },
    }
  }
}
