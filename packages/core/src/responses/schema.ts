import { z } from 'zod'

/** Lenient, for the same reasons as the other two surfaces. */
const contentPart = z.looseObject({
  type: z.string(),
  text: z.string().optional(),
})

const inputItem = z.looseObject({
  type: z.string().optional(),
  role: z.string().optional(),
  content: z.union([z.string(), z.array(contentPart)]).optional(),
})

/** `input` is either a bare string or a list of items. */
const input = z.union([z.string(), z.array(inputItem)])

const toolDefinition = z.looseObject({
  type: z.string().optional(),
  name: z.string().optional(),
  description: z.string().optional(),
  parameters: z.unknown().optional(),
})

export const responsesRequestSchema = z.looseObject({
  model: z.string(),
  input,
  instructions: z.string().optional(),
  stream: z.boolean().optional(),
  store: z.boolean().optional(),
  previous_response_id: z.string().optional(),
  tools: z.array(toolDefinition).optional(),
  max_output_tokens: z.number().optional(),
  temperature: z.number().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
})

export type ResponsesRequest = z.infer<typeof responsesRequestSchema>
