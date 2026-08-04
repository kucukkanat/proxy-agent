import type {
  AssistantContent,
  ModelMessage,
  SystemModelMessage,
  ToolContent,
  UserContent,
} from 'ai'
import { err, ok, type Result } from 'neverthrow'
import type { WireTool } from '../agent/client-tools'
import type { ProxyFailure } from '../failure'
import { type AnthropicMessage, blockSchemas, messagesRequestSchema } from './schema'

export interface IngestedMessages {
  readonly model: string
  readonly instructions: readonly SystemModelMessage[]
  readonly messages: readonly ModelMessage[]
  readonly tools: readonly WireTool[]
  readonly stream: boolean
  readonly conversationId: string | undefined
}

type UserPart = Extract<UserContent, unknown[]>[number]

/** tool_result content is a string, or blocks of which only text survives. */
const textOfResult = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return content === undefined ? '' : JSON.stringify(content)
  return content
    .map((entry) => {
      const parsed = blockSchemas.text.safeParse(entry)
      return parsed.success ? parsed.data.text : typeof entry === 'string' ? entry : ''
    })
    .join('')
}

const blocksOf = (message: AnthropicMessage): readonly unknown[] =>
  typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content

/** Anthropic images arrive base64-in-source or as a url; the SDK accepts both as strings. */
const imageOf = (block: unknown): UserPart | undefined => {
  const parsed = blockSchemas.image.safeParse(block)
  if (!parsed.success) return undefined
  const { source } = parsed.data
  if (source.url !== undefined) return { type: 'image', image: source.url }
  if (source.data === undefined) return undefined
  return source.media_type === undefined
    ? { type: 'image', image: source.data }
    : { type: 'image', image: source.data, mediaType: source.media_type }
}

export const ingestMessages = (body: unknown): Result<IngestedMessages, ProxyFailure> => {
  const parsed = messagesRequestSchema.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return err({
      kind: 'invalid-request',
      pointer: issue?.path.join('.') ?? '',
      message: issue?.message ?? 'Invalid request body.',
    })
  }
  const request = parsed.data

  // `system` is `string | TextBlockParam[]`. The array shape must survive as one
  // block per entry: Claude Code puts an attribution block FIRST and strips it
  // positionally, and each block can carry its own `cache_control` breakpoint.
  // Joining them (as most proxies do) defeats both and changes the cache key.
  const instructions: SystemModelMessage[] =
    request.system === undefined
      ? []
      : typeof request.system === 'string'
        ? [{ role: 'system', content: request.system }]
        : request.system.map((block) => ({ role: 'system', content: block.text }))

  // `tool_result` carries only `tool_use_id`, but the SDK's ToolResultPart needs
  // a name, so remember what each id was called when it was requested.
  const toolNames = new Map<string, string>()
  const messages: ModelMessage[] = []

  for (const message of request.messages) {
    const blocks = blocksOf(message)

    if (message.role === 'assistant') {
      messages.push({ role: 'assistant', content: assistantParts(blocks, toolNames) })
      continue
    }

    // A user turn may carry tool_result blocks, which the SDK models as a
    // SEPARATE `tool` message. They answer the preceding assistant turn, so they
    // are emitted before whatever else the user said.
    const results: ToolContent = []
    const userParts: UserPart[] = []

    for (const block of blocks) {
      const result = blockSchemas.toolResult.safeParse(block)
      if (result.success) {
        results.push({
          type: 'tool-result',
          toolCallId: result.data.tool_use_id,
          toolName: toolNames.get(result.data.tool_use_id) ?? '',
          output: { type: 'text', value: textOfResult(result.data.content) },
        })
        continue
      }
      const text = blockSchemas.text.safeParse(block)
      if (text.success) {
        userParts.push({ type: 'text', text: text.data.text })
        continue
      }
      const image = imageOf(block)
      if (image !== undefined) userParts.push(image)
    }

    if (results.length > 0) messages.push({ role: 'tool', content: results })
    if (userParts.length > 0) messages.push({ role: 'user', content: userParts })
  }

  if (messages.length === 0) {
    return err({
      kind: 'invalid-request',
      pointer: 'messages',
      message: 'messages: at least one message is required.',
    })
  }

  return ok({
    model: request.model,
    instructions,
    messages,
    tools: (request.tools ?? []).map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.input_schema,
    })),
    stream: request.stream ?? false,
    conversationId: request.metadata?.user_id,
  })
}

const assistantParts = (
  blocks: readonly unknown[],
  toolNames: Map<string, string>,
): AssistantContent => {
  const parts: Extract<AssistantContent, unknown[]> = []
  for (const block of blocks) {
    const text = blockSchemas.text.safeParse(block)
    if (text.success) {
      parts.push({ type: 'text', text: text.data.text })
      continue
    }
    const toolUse = blockSchemas.toolUse.safeParse(block)
    if (toolUse.success) {
      toolNames.set(toolUse.data.id, toolUse.data.name)
      parts.push({
        type: 'tool-call',
        toolCallId: toolUse.data.id,
        toolName: toolUse.data.name,
        input: toolUse.data.input,
      })
      continue
    }
    const thinking = blockSchemas.thinking.safeParse(block)
    if (thinking.success) {
      parts.push({
        type: 'reasoning',
        text: thinking.data.thinking,
        // Signatures must round-trip verbatim: a modified thinking block is
        // rejected by position on the next turn.
        ...(thinking.data.signature === undefined
          ? {}
          : { providerOptions: { anthropic: { signature: thinking.data.signature } } }),
      })
    }
  }
  return parts
}
