import { z } from 'zod'

/**
 * Lenient, like the OpenAI schema and for the same reason: `anthropic-beta` is a
 * comma-separated, ever-growing list whose paired body fields change with every
 * Claude Code release, so allowlisting is a losing game. Claude Code also sends
 * `thinking: {"type": "adaptive"}` for any model id it does not recognise —
 * including our aliases — and must never be 400'd for it.
 */
const cacheControl = z.looseObject({ type: z.string() }).optional()

const textBlock = z.looseObject({
  type: z.literal('text'),
  text: z.string(),
  cache_control: cacheControl,
})

const imageBlock = z.looseObject({
  type: z.literal('image'),
  source: z.looseObject({
    type: z.string(),
    media_type: z.string().optional(),
    data: z.string().optional(),
    url: z.string().optional(),
  }),
})

const toolUseBlock = z.looseObject({
  type: z.literal('tool_use'),
  id: z.string(),
  name: z.string(),
  input: z.unknown(),
})

const toolResultBlock = z.looseObject({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  content: z.unknown().optional(),
  is_error: z.boolean().optional(),
})

const thinkingBlock = z.looseObject({
  type: z.literal('thinking'),
  thinking: z.string(),
  signature: z.string().optional(),
})

const anyBlock = z.looseObject({ type: z.string() })

const contentBlock = z.union([
  textBlock,
  imageBlock,
  toolUseBlock,
  toolResultBlock,
  thinkingBlock,
  anyBlock,
])

/**
 * Per-block schemas, re-exported so ingest can narrow a parsed block by trying
 * each in turn.
 *
 * The union above cannot discriminate on `type` in TypeScript, because its
 * `anyBlock` fallback types `type` as `string` rather than a literal — the price
 * of accepting block kinds we do not model. Re-parsing gives real narrowing
 * without index access or casts.
 */
export const blockSchemas = {
  text: textBlock,
  image: imageBlock,
  toolUse: toolUseBlock,
  toolResult: toolResultBlock,
  thinking: thinkingBlock,
} as const

const message = z.looseObject({
  role: z.string(),
  content: z.union([z.string(), z.array(contentBlock)]),
})

/** `system` is a union, and the array shape must survive — see ingest. */
const system = z.union([z.string(), z.array(textBlock)])

const toolDefinition = z.looseObject({
  name: z.string(),
  description: z.string().optional(),
  input_schema: z.unknown().optional(),
})

export const messagesRequestSchema = z.looseObject({
  model: z.string(),
  messages: z.array(message),
  max_tokens: z.number().optional(),
  system: system.optional(),
  stream: z.boolean().optional(),
  tools: z.array(toolDefinition).optional(),
  tool_choice: z.unknown().optional(),
  temperature: z.number().optional(),
  top_p: z.number().optional(),
  top_k: z.number().optional(),
  stop_sequences: z.array(z.string()).optional(),
  thinking: z.unknown().optional(),
  metadata: z.looseObject({ user_id: z.string().optional() }).optional(),
})

/** `count_tokens` accepts neither `max_tokens` nor `stream`. */
export const countTokensRequestSchema = messagesRequestSchema.omit({
  max_tokens: true,
  stream: true,
})

export type MessagesRequest = z.infer<typeof messagesRequestSchema>
export type AnthropicMessage = z.infer<typeof message>
export type AnthropicContentBlock = z.infer<typeof contentBlock>
