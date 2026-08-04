import type { ModelMessage, SystemModelMessage, UserContent } from 'ai'
import { err, ok, type Result } from 'neverthrow'
import type { WireTool } from '../agent/client-tools'
import type { ProxyFailure } from '../failure'
import { responsesRequestSchema } from './schema'

export interface IngestedResponses {
  readonly model: string
  readonly instructions: readonly SystemModelMessage[]
  readonly messages: readonly ModelMessage[]
  readonly tools: readonly WireTool[]
  readonly stream: boolean
  readonly store: boolean
  readonly previousResponseId: string | undefined
}

type UserPart = Extract<UserContent, unknown[]>[number]

const partsOf = (content: unknown): UserContent => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: UserPart[] = []
  for (const entry of content) {
    const part = entry as { type?: string; text?: unknown }
    if (typeof part.text === 'string') parts.push({ type: 'text', text: part.text })
  }
  return parts.length === 0 ? '' : parts
}

export const ingestResponses = (body: unknown): Result<IngestedResponses, ProxyFailure> => {
  const parsed = responsesRequestSchema.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return err({
      kind: 'invalid-request',
      pointer: issue?.path.join('.') ?? '',
      message: issue?.message ?? 'Invalid request body.',
    })
  }
  const request = parsed.data

  // The Responses API carries the system prompt in a top-level `instructions`
  // field rather than as a message, which is the one genuinely nicer thing about
  // its shape.
  const instructions: SystemModelMessage[] =
    request.instructions === undefined ? [] : [{ role: 'system', content: request.instructions }]

  const messages: ModelMessage[] = []
  if (typeof request.input === 'string') {
    messages.push({ role: 'user', content: request.input })
  } else {
    for (const item of request.input) {
      const content = partsOf(item.content)
      switch (item.role) {
        case 'system':
        case 'developer':
          instructions.push({ role: 'system', content: typeof content === 'string' ? content : '' })
          break
        case 'assistant':
          messages.push({ role: 'assistant', content: typeof content === 'string' ? content : '' })
          break
        default:
          messages.push({ role: 'user', content })
      }
    }
  }

  if (messages.length === 0 && request.previous_response_id === undefined) {
    return err({
      kind: 'invalid-request',
      pointer: 'input',
      message: 'input: at least one message is required.',
    })
  }

  return ok({
    model: request.model,
    instructions,
    messages,
    tools: (request.tools ?? [])
      .filter((tool) => tool.name !== undefined)
      .map((tool) => ({
        name: tool.name ?? '',
        description: tool.description,
        parameters: tool.parameters,
      })),
    stream: request.stream ?? false,
    store: request.store ?? false,
    previousResponseId: request.previous_response_id,
  })
}
