import type { LanguageModelUsage } from 'ai'
import type { ProxyEvent } from '../turn/event'
import { toAnthropicUsage } from '../turn/usage'
import { frameOf, type WireFrame } from '../wire/frame'
import { stopReasonOf } from './finish-reason'

export interface MessageContext {
  readonly id: string
  readonly model: string
  /** 'signed-only' drops thinking blocks that arrive without a signature. */
  readonly reasoning: 'signed-only' | 'omit'
}

const EMPTY_USAGE: LanguageModelUsage = {
  inputTokens: undefined,
  inputTokenDetails: {
    noCacheTokens: undefined,
    cacheReadTokens: undefined,
    cacheWriteTokens: undefined,
  },
  outputTokens: undefined,
  outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
  totalTokens: undefined,
}

/**
 * Tracks the content-block state machine.
 *
 * Anthropic block indices are NOT a counter: exactly one block may be open at a
 * time, indices are contiguous and monotonic from 0, and every
 * `content_block_start` must be closed before the next opens. This is also a
 * different index space from OpenAI's `tool_calls[].index`, which counts only
 * tool calls — conflating them misroutes deltas as soon as text precedes a tool.
 */
class BlockState {
  private index = -1
  private open = false

  start(): number {
    this.index += 1
    this.open = true
    return this.index
  }

  get current(): number {
    return this.index
  }

  get isOpen(): boolean {
    return this.open
  }

  close(): number {
    this.open = false
    return this.index
  }
}

export async function* toAnthropicStream(
  events: AsyncIterable<ProxyEvent>,
  context: MessageContext,
): AsyncIterable<WireFrame> {
  const blocks = new BlockState()
  const toolBlockIndex = new Map<string, number>()
  let surfacedToolCalls = 0
  let usage: LanguageModelUsage = EMPTY_USAGE
  let started = false

  // Reasoning is buffered because a thinking block is only emitted once a
  // genuine signature arrives — clients replay these verbatim and an unsigned or
  // forged block is rejected by position on the next turn.
  let pendingReasoning = ''

  const closeOpenBlock = (): WireFrame | undefined =>
    blocks.isOpen
      ? frameOf({ type: 'content_block_stop', index: blocks.close() }, 'content_block_stop')
      : undefined

  for await (const event of events) {
    switch (event.type) {
      case 'start':
        started = true
        yield frameOf(
          {
            type: 'message_start',
            message: {
              id: context.id,
              type: 'message',
              role: 'assistant',
              model: context.model,
              content: [],
              stop_reason: null,
              stop_sequence: null,
              usage: toAnthropicUsage(usage),
            },
          },
          'message_start',
        )
        break

      case 'text-start': {
        const closing = closeOpenBlock()
        if (closing !== undefined) yield closing
        yield frameOf(
          {
            type: 'content_block_start',
            index: blocks.start(),
            content_block: { type: 'text', text: '', citations: null },
          },
          'content_block_start',
        )
        break
      }

      case 'text-delta':
        if (!blocks.isOpen) {
          yield frameOf(
            {
              type: 'content_block_start',
              index: blocks.start(),
              content_block: { type: 'text', text: '', citations: null },
            },
            'content_block_start',
          )
        }
        yield frameOf(
          {
            type: 'content_block_delta',
            index: blocks.current,
            delta: { type: 'text_delta', text: event.text },
          },
          'content_block_delta',
        )
        break

      case 'text-end': {
        const closing = closeOpenBlock()
        if (closing !== undefined) yield closing
        break
      }

      case 'reasoning-delta':
        if (context.reasoning === 'omit') break
        pendingReasoning += event.text
        if (event.signature === undefined) break
        // The signature arrived: emit the whole block at once, then reset.
        {
          const closing = closeOpenBlock()
          if (closing !== undefined) yield closing
          const index = blocks.start()
          yield frameOf(
            {
              type: 'content_block_start',
              index,
              content_block: { type: 'thinking', thinking: '', signature: '' },
            },
            'content_block_start',
          )
          yield frameOf(
            {
              type: 'content_block_delta',
              index,
              delta: { type: 'thinking_delta', thinking: pendingReasoning },
            },
            'content_block_delta',
          )
          yield frameOf(
            {
              type: 'content_block_delta',
              index,
              delta: { type: 'signature_delta', signature: event.signature },
            },
            'content_block_delta',
          )
          yield frameOf({ type: 'content_block_stop', index: blocks.close() }, 'content_block_stop')
          pendingReasoning = ''
        }
        break

      case 'tool-input-start': {
        const closing = closeOpenBlock()
        if (closing !== undefined) yield closing
        const index = blocks.start()
        toolBlockIndex.set(event.id, index)
        surfacedToolCalls += 1
        yield frameOf(
          {
            type: 'content_block_start',
            index,
            // A tool_use block always starts with an empty input object; the
            // arguments arrive as partial_json string fragments.
            content_block: { type: 'tool_use', id: event.id, name: event.toolName, input: {} },
          },
          'content_block_start',
        )
        break
      }

      case 'tool-input-delta':
        if (toolBlockIndex.get(event.id) === undefined) break
        yield frameOf(
          {
            type: 'content_block_delta',
            index: blocks.current,
            delta: { type: 'input_json_delta', partial_json: event.delta },
          },
          'content_block_delta',
        )
        break

      case 'tool-call': {
        if (toolBlockIndex.has(event.id)) break
        // Never streamed its input: synthesise the whole block.
        const closing = closeOpenBlock()
        if (closing !== undefined) yield closing
        const index = blocks.start()
        toolBlockIndex.set(event.id, index)
        surfacedToolCalls += 1
        yield frameOf(
          {
            type: 'content_block_start',
            index,
            content_block: { type: 'tool_use', id: event.id, name: event.toolName, input: {} },
          },
          'content_block_start',
        )
        yield frameOf(
          {
            type: 'content_block_delta',
            index,
            delta: { type: 'input_json_delta', partial_json: JSON.stringify(event.input) },
          },
          'content_block_delta',
        )
        yield frameOf({ type: 'content_block_stop', index: blocks.close() }, 'content_block_stop')
        break
      }

      case 'finish': {
        usage = event.usage
        const closing = closeOpenBlock()
        if (closing !== undefined) yield closing

        const stopReason = stopReasonOf(event.finishReason, surfacedToolCalls)
        if (stopReason === undefined) {
          yield errorFrame('The agent run failed.')
          return // No message_stop after an error event.
        }
        yield frameOf(
          {
            type: 'message_delta',
            delta: { stop_reason: stopReason, stop_sequence: null },
            // Anthropic's message_delta usage is CUMULATIVE, unlike OpenAI's
            // single terminal chunk.
            usage: toAnthropicUsage(usage),
          },
          'message_delta',
        )
        yield frameOf({ type: 'message_stop' }, 'message_stop')
        return
      }

      case 'error': {
        const closing = closeOpenBlock()
        if (closing !== undefined) yield closing
        yield errorFrame(
          event.failure.kind === 'agent-failed' ? event.failure.message : 'Request failed.',
        )
        return
      }

      case 'abort':
        return

      case 'reasoning-start':
      case 'reasoning-end':
      case 'tool-result':
        break
    }
  }

  if (started) yield errorFrame('The agent stream ended unexpectedly.')
}

/** The Anthropic SDK throws on the SSE EVENT NAME, so it must be `error`. */
const errorFrame = (message: string): WireFrame =>
  frameOf({ type: 'error', error: { type: 'api_error', message } }, 'error')
