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
import { type ChatMessage, chatCompletionRequestSchema } from './schema'

export interface IngestedRequest {
  readonly model: string
  /** System and `developer` blocks, hoisted out of the message list, order preserved. */
  readonly instructions: readonly SystemModelMessage[]
  readonly messages: readonly ModelMessage[]
  readonly tools: readonly WireTool[]
  readonly stream: boolean
  readonly includeUsage: boolean
}

const textOf = (content: ChatMessage['content']): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => (part.type === 'text' && 'text' in part ? String(part.text) : ''))
    .join('')
}

const userContentOf = (content: ChatMessage['content']): UserContent => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = content.flatMap((part): UserContent & object => {
    if (part.type === 'text' && 'text' in part) return [{ type: 'text', text: String(part.text) }]
    if (part.type === 'image_url' && 'image_url' in part) {
      // The SDK accepts data: URIs and https URLs alike, so the string passes through.
      const url = (part.image_url as { url: string }).url
      return [{ type: 'image', image: url }]
    }
    return []
  })
  return parts.length === 0 ? '' : parts
}

const assistantContentOf = (source: ChatMessage): AssistantContent => {
  const text = textOf(source.content)
  const calls = source.tool_calls ?? []
  if (calls.length === 0) return text

  const parts: Extract<AssistantContent, unknown[]> = []
  if (text.length > 0) parts.push({ type: 'text', text })
  for (const call of calls) {
    parts.push({
      type: 'tool-call',
      toolCallId: call.id,
      toolName: call.function.name,
      input: parseArguments(call.function.arguments),
    })
  }
  return parts
}

/** Tool arguments arrive as a JSON string; a malformed one is the model's problem, not a crash. */
const parseArguments = (raw: string): unknown => {
  try {
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

const toolContentOf = (source: ChatMessage): ToolContent => [
  {
    type: 'tool-result',
    toolCallId: source.tool_call_id ?? '',
    toolName: source.name ?? '',
    output: { type: 'text', value: textOf(source.content) },
  },
]

export const ingestChatCompletion = (body: unknown): Result<IngestedRequest, ProxyFailure> => {
  const parsed = chatCompletionRequestSchema.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return err({
      kind: 'invalid-request',
      pointer: issue?.path.join('.') ?? '',
      message: issue?.message ?? 'Invalid request body.',
    })
  }

  const request = parsed.data
  const instructions: SystemModelMessage[] = []
  const messages: ModelMessage[] = []

  for (const source of request.messages) {
    switch (source.role) {
      // `developer` is the Responses-era rename of `system`; both mean the same
      // thing here and both must survive as separate blocks so ordering and any
      // per-block cache boundaries are preserved.
      case 'system':
      case 'developer':
        instructions.push({ role: 'system', content: textOf(source.content) })
        break
      case 'user':
        messages.push({ role: 'user', content: userContentOf(source.content) })
        break
      case 'assistant':
        messages.push({ role: 'assistant', content: assistantContentOf(source) })
        break
      case 'tool':
        messages.push({ role: 'tool', content: toolContentOf(source) })
        break
      default:
        return err({
          kind: 'invalid-request',
          pointer: 'messages.role',
          message: `Unsupported message role \`${source.role}\`.`,
        })
    }
  }

  if (messages.length === 0) {
    return err({
      kind: 'invalid-request',
      pointer: 'messages',
      message: 'At least one non-system message is required.',
    })
  }

  return ok({
    model: request.model,
    instructions,
    messages,
    tools: (request.tools ?? []).map((tool) => ({
      name: tool.function.name,
      description: tool.function.description,
      parameters: tool.function.parameters,
    })),
    stream: request.stream ?? false,
    includeUsage: request.stream_options?.include_usage ?? false,
  })
}
