import type { LanguageModelUsage } from 'ai'
import { toOpenAIError } from '../failure'
import type { ProxyEvent } from '../turn/event'
import { toOpenAIUsage } from '../turn/usage'
import { DONE, frameOf, type WireFrame } from '../wire/frame'
import { finishReasonOf } from './finish-reason'

export interface ChunkContext {
  readonly id: string
  readonly model: string
  readonly created: number
  readonly includeUsage: boolean
}

const chunk = (
  context: ChunkContext,
  delta: Record<string, unknown>,
  finishReason: string | null,
): WireFrame =>
  frameOf({
    id: context.id,
    object: 'chat.completion.chunk',
    created: context.created,
    model: context.model,
    choices: [{ index: 0, delta, finish_reason: finishReason, logprobs: null }],
  })

/**
 * Renders canonical events as `chat.completion.chunk` frames.
 *
 * Tracks tool-call indices separately from any other numbering: OpenAI's
 * `tool_calls[].index` counts tool calls only, while Anthropic's block index
 * counts every content block. Conflating the two is the single most common bug
 * in prior-art proxies.
 */
export async function* toOpenAIStream(
  events: AsyncIterable<ProxyEvent>,
  context: ChunkContext,
): AsyncIterable<WireFrame> {
  const toolIndex = new Map<string, number>()
  let started = false
  let usage: LanguageModelUsage | undefined

  for await (const event of events) {
    switch (event.type) {
      case 'start':
        // The first chunk carries the assistant role and no content, which is
        // what clients use to open the message.
        started = true
        yield chunk(context, { role: 'assistant', content: '' }, null)
        break

      case 'text-delta':
        yield chunk(context, { content: event.text }, null)
        break

      case 'tool-input-start': {
        const index = toolIndex.size
        toolIndex.set(event.id, index)
        // First fragment carries index + id + type + name + empty arguments.
        yield chunk(
          context,
          {
            tool_calls: [
              {
                index,
                id: event.id,
                type: 'function',
                function: { name: event.toolName, arguments: '' },
              },
            ],
          },
          null,
        )
        break
      }

      case 'tool-input-delta': {
        const index = toolIndex.get(event.id)
        if (index === undefined) break
        // Every later fragment carries index and an `arguments` substring ONLY.
        // Re-sending id or name breaks client-side accumulation.
        yield chunk(
          context,
          { tool_calls: [{ index, function: { arguments: event.delta } }] },
          null,
        )
        break
      }

      case 'tool-call': {
        if (toolIndex.has(event.id)) break
        // A tool call that never streamed its input: synthesise it whole.
        const index = toolIndex.size
        toolIndex.set(event.id, index)
        yield chunk(
          context,
          {
            tool_calls: [
              {
                index,
                id: event.id,
                type: 'function',
                function: { name: event.toolName, arguments: JSON.stringify(event.input) },
              },
            ],
          },
          null,
        )
        break
      }

      case 'finish': {
        usage = event.usage
        const reason = finishReasonOf(event.finishReason, toolIndex.size)
        if (reason === undefined) {
          yield errorFrame('The agent run failed.')
          return // No [DONE]: it would mask the error in the client's SSE loop.
        }
        yield chunk(context, {}, reason)
        if (context.includeUsage && usage !== undefined) {
          // The usage chunk carries an EMPTY choices array, not a null.
          yield frameOf({
            id: context.id,
            object: 'chat.completion.chunk',
            created: context.created,
            model: context.model,
            choices: [],
            usage: toOpenAIUsage(usage),
          })
        }
        yield DONE
        return
      }

      case 'error':
        yield errorFrame(
          event.failure.kind === 'agent-failed' ? event.failure.message : 'Request failed.',
        )
        return

      case 'abort':
        return

      // Reasoning has no standard representation in Chat Completions, and tool
      // results are server-side detail the client never asked for.
      case 'text-start':
      case 'text-end':
      case 'reasoning-start':
      case 'reasoning-delta':
      case 'reasoning-end':
      case 'tool-result':
        break
    }
  }

  // The source ended without a `finish` — which happens whenever the agent
  // errored, because the SDK emits no `finish` part in that case.
  if (started) yield errorFrame('The agent stream ended unexpectedly.')
}

const errorFrame = (message: string): WireFrame =>
  frameOf(toOpenAIError({ kind: 'agent-failed', message }))
