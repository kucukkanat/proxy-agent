import { z } from 'zod'

/**
 * Deliberately LENIENT.
 *
 * Every object is loose and almost every field optional, because rejecting a
 * field the real API accepts is a worse failure than ignoring one we do not
 * implement. `include_obfuscation`, for instance, is new, on by default at
 * OpenAI, and adds a random-padding field to every delta — a strict schema
 * would 400 the entire modern SDK.
 */
const textPart = z.looseObject({
  type: z.literal('text'),
  text: z.string(),
})

const imagePart = z.looseObject({
  type: z.literal('image_url'),
  image_url: z.looseObject({ url: z.string(), detail: z.string().optional() }),
})

const contentPart = z.union([textPart, imagePart, z.looseObject({ type: z.string() })])

const content = z.union([z.string(), z.array(contentPart), z.null()])

const toolCall = z.looseObject({
  id: z.string(),
  type: z.literal('function').optional(),
  function: z.looseObject({ name: z.string(), arguments: z.string() }),
})

const message = z.looseObject({
  role: z.string(),
  content: content.optional(),
  name: z.string().optional(),
  tool_calls: z.array(toolCall).optional(),
  tool_call_id: z.string().optional(),
})

const functionTool = z.looseObject({
  type: z.literal('function').optional(),
  function: z.looseObject({
    name: z.string(),
    description: z.string().optional(),
    parameters: z.unknown().optional(),
  }),
})

export const chatCompletionRequestSchema = z.looseObject({
  model: z.string(),
  messages: z.array(message),
  stream: z.boolean().optional(),
  stream_options: z.looseObject({ include_usage: z.boolean().optional() }).optional(),
  tools: z.array(functionTool).optional(),
  tool_choice: z.unknown().optional(),
  max_tokens: z.number().optional(),
  max_completion_tokens: z.number().optional(),
  temperature: z.number().optional(),
  top_p: z.number().optional(),
  stop: z.union([z.string(), z.array(z.string())]).optional(),
  n: z.number().optional(),
  user: z.string().optional(),
})

export type ChatCompletionRequest = z.infer<typeof chatCompletionRequestSchema>
export type ChatMessage = z.infer<typeof message>
export type ChatToolCall = z.infer<typeof toolCall>
