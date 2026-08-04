import { dynamicTool, jsonSchema, type ToolSet } from 'ai'
import { err, ok, type Result } from 'neverthrow'
import type { ProxyFailure } from '../failure'

export interface WireTool {
  readonly name: string
  readonly description?: string | undefined
  readonly parameters: unknown
}

/** Any JSON Schema is acceptable; an absent one means "no arguments". */
const EMPTY_SCHEMA = { type: 'object', properties: {} } as const

/**
 * Converts caller-declared tools into AI SDK tools **without** an `execute`.
 *
 * That omission is the whole mechanism: a tool with no executor is a documented
 * loop-exit condition, so the agent surfaces the call and stops instead of
 * running it — which is exactly `finish_reason: "tool_calls"`. No proxy-side
 * interception is involved.
 *
 * `dynamicTool` is the right primitive because caller tool names and shapes are
 * only known at runtime, so there is no static `ToolSet` type to satisfy.
 */
export const toClientTools = (tools: readonly WireTool[]): Result<ToolSet, ProxyFailure> => {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const tool of tools) {
    if (seen.has(tool.name)) duplicates.add(tool.name)
    seen.add(tool.name)
  }
  if (duplicates.size > 0) {
    return err({ kind: 'tool-name-collision', names: [...duplicates] })
  }

  const result: Record<string, ReturnType<typeof dynamicTool>> = {}
  for (const tool of tools) {
    result[tool.name] = dynamicTool({
      ...(tool.description === undefined ? {} : { description: tool.description }),
      inputSchema: jsonSchema(
        (typeof tool.parameters === 'object' && tool.parameters !== null
          ? tool.parameters
          : EMPTY_SCHEMA) as Parameters<typeof jsonSchema>[0],
      ),
    })
  }
  return ok(result)
}

/**
 * The per-request half of the tool-mode invariant.
 *
 * The construction-time check only sees prebuilt agents; a factory or a
 * `prepareCall` hook can still install server-side tools we never saw. Checking
 * the names actually emitted catches those, and catches them as a typed failure
 * rather than as a tool call the caller cannot possibly execute.
 */
export const assertClientToolsOnly = (
  emittedToolNames: readonly string[],
  clientTools: ToolSet,
  agentId: string,
): ProxyFailure | undefined => {
  const allowed = new Set(Object.keys(clientTools))
  const foreign = [...new Set(emittedToolNames.filter((name) => !allowed.has(name)))]
  return foreign.length === 0
    ? undefined
    : { kind: 'server-tools-in-client-mode', agentId, names: foreign }
}
