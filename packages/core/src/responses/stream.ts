import type { LanguageModelUsage } from 'ai'
import type { ProxyEvent } from '../turn/event'
import { frameOf, type WireFrame } from '../wire/frame'

export interface ResponseContext {
  readonly id: string
  readonly model: string
  readonly createdAt: number
}

const usageOf = (usage: LanguageModelUsage | undefined) => ({
  input_tokens: usage?.inputTokens ?? 0,
  output_tokens: usage?.outputTokens ?? 0,
  total_tokens: usage?.totalTokens ?? (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0),
})

const shell = (context: ResponseContext, status: string, extra: object = {}) => ({
  id: context.id,
  object: 'response',
  created_at: context.createdAt,
  model: context.model,
  status,
  ...extra,
})

/**
 * Renders canonical events as Responses API SSE.
 *
 * Unlike Chat Completions, this surface is a strict protocol rather than a bag
 * of deltas: every frame carries a monotonic `sequence_number`, and the item and
 * content-part lifecycles must open and close in order. Clients discard
 * `output_text.delta` frames that arrive before a matching `content_part.added`,
 * so skipping the scaffolding produces an empty response rather than an error.
 */
export async function* toResponsesStream(
  events: AsyncIterable<ProxyEvent>,
  context: ResponseContext,
): AsyncIterable<WireFrame> {
  let sequence = 0
  const next = (type: string, payload: object): WireFrame =>
    frameOf({ type, sequence_number: sequence++, ...payload }, type)

  const itemId = `msg_${context.id.slice(-16)}`
  let text = ''
  let usage: LanguageModelUsage | undefined
  let contentOpen = false
  let started = false

  const openContent = function* () {
    yield next('response.output_item.added', {
      output_index: 0,
      item: { id: itemId, type: 'message', role: 'assistant', status: 'in_progress', content: [] },
    })
    yield next('response.content_part.added', {
      item_id: itemId,
      output_index: 0,
      content_index: 0,
      part: { type: 'output_text', text: '', annotations: [] },
    })
  }

  const closeContent = function* () {
    yield next('response.output_text.done', {
      item_id: itemId,
      output_index: 0,
      content_index: 0,
      text,
    })
    yield next('response.content_part.done', {
      item_id: itemId,
      output_index: 0,
      content_index: 0,
      part: { type: 'output_text', text, annotations: [] },
    })
    yield next('response.output_item.done', {
      output_index: 0,
      item: {
        id: itemId,
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    })
  }

  for await (const event of events) {
    switch (event.type) {
      case 'start':
        started = true
        yield next('response.created', { response: shell(context, 'in_progress') })
        yield next('response.in_progress', { response: shell(context, 'in_progress') })
        break

      case 'text-delta':
        if (!contentOpen) {
          contentOpen = true
          yield* openContent()
        }
        text += event.text
        yield next('response.output_text.delta', {
          item_id: itemId,
          output_index: 0,
          content_index: 0,
          delta: event.text,
        })
        break

      case 'finish': {
        usage = event.usage
        if (contentOpen) yield* closeContent()
        yield next('response.completed', {
          response: shell(context, 'completed', {
            output: [
              {
                id: itemId,
                type: 'message',
                role: 'assistant',
                status: 'completed',
                content: [{ type: 'output_text', text, annotations: [] }],
              },
            ],
            usage: usageOf(usage),
          }),
        })
        return
      }

      case 'error':
        yield next('response.failed', {
          response: shell(context, 'failed', {
            error: {
              code: 'server_error',
              message:
                event.failure.kind === 'agent-failed' ? event.failure.message : 'Request failed.',
            },
          }),
        })
        return

      case 'abort':
        yield next('response.incomplete', {
          response: shell(context, 'incomplete', {
            incomplete_details: { reason: 'cancelled' },
          }),
        })
        return

      // Tool calls and reasoning have their own item types on this surface;
      // until those land they are omitted rather than mis-encoded as text.
      default:
        break
    }
  }

  if (started) {
    yield next('response.failed', {
      response: shell(context, 'failed', {
        error: { code: 'server_error', message: 'The agent stream ended unexpectedly.' },
      }),
    })
  }
}
