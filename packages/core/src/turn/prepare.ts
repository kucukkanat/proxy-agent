import type { ModelMessage, SystemModelMessage, ToolSet } from 'ai'
import { err, ok, type Result } from 'neverthrow'
import { assertClientToolsOnly, toClientTools, type WireTool } from '../agent/client-tools'
import type { ProxyFailure } from '../failure'
import type { Registry } from '../registry'
import { fromAiSdkAgent } from '../source/ai-sdk'
import { isAgentSource } from '../source/source'
import type { ProxyWarning, RequestContext, Surface } from '../types'
import type { ProxyEvent } from './event'

export interface DecodedRequest {
  readonly model: string
  readonly instructions: readonly SystemModelMessage[]
  readonly messages: readonly ModelMessage[]
  readonly tools: readonly WireTool[]
}

export interface PreparedTurn {
  readonly agentId: string
  readonly serverMode: boolean
  readonly clientTools: ToolSet
  readonly warnings: readonly ProxyWarning[]
  /** Already guarded: in client mode, a foreign tool call becomes an error event. */
  readonly events: AsyncIterable<ProxyEvent>
  readonly context: RequestContext
}

/**
 * The surface-agnostic half of handling an inference request: pick the agent,
 * apply the tool mode, and start the source.
 *
 * Shared so the two wire surfaces cannot drift on any of it — a tool-mode rule
 * enforced on only one surface would be worse than none.
 */
export const prepareTurn = (options: {
  readonly request: Request
  readonly registry: Registry
  readonly pathAgentId: string | undefined
  readonly surface: Surface
  readonly decoded: DecodedRequest
  readonly onWarning: ((warning: ProxyWarning) => void) | undefined
  readonly timeoutMs: number
}): Result<PreparedTurn, ProxyFailure> => {
  const { decoded, registry } = options
  const selected =
    options.pathAgentId !== undefined
      ? mapEntry(registry, options.pathAgentId)
      : registry.byModel(decoded.model)

  if (selected === undefined) {
    return err({ kind: 'unknown-model', model: decoded.model })
  }

  // In server mode the agent owns its tools, so the caller's are dropped — but
  // loudly. Silently ignoring them is the failure mode that has burned users of
  // every prior-art proxy: the caller sees a plain answer and never learns why
  // its tools were never called.
  const serverMode = selected.entry.toolMode === 'server'
  const warnings: ProxyWarning[] = []
  if (serverMode && decoded.tools.length > 0) {
    warnings.push({ kind: 'client-tools-ignored', toolNames: decoded.tools.map((t) => t.name) })
  }
  for (const warning of warnings) options.onWarning?.(warning)

  const built = serverMode ? ok<ToolSet, ProxyFailure>({}) : toClientTools(decoded.tools)
  if (built.isErr()) return err(built.error)
  const clientTools = built.value

  // The agent is cancelled by whichever comes first: the client going away, or
  // the turn budget expiring. Both must reach `agent.stream({ abortSignal })` or
  // a disconnected client leaves the agent burning tokens into a closed socket.
  const signal = AbortSignal.any([options.request.signal, AbortSignal.timeout(options.timeoutMs)])

  const context: RequestContext = {
    request: options.request,
    surface: options.surface,
    agentId: selected.id,
    model: decoded.model,
    instructions: decoded.instructions,
    messages: decoded.messages,
    clientTools,
    signal,
  }

  const source = isAgentSource(selected.entry.agent)
    ? selected.entry.agent
    : fromAiSdkAgent(selected.entry.agent)
  const raw = source.run(context)
  return ok({
    agentId: selected.id,
    serverMode,
    clientTools,
    warnings,
    events: serverMode ? raw : guardClientTools(raw, clientTools, selected.id),
    context,
  })
}

const mapEntry = (registry: Registry, id: string) => {
  const entry = registry.get(id)
  return entry === undefined ? undefined : { id, entry }
}

/**
 * Enforces the client-tool invariant mid-stream.
 *
 * Construction-time checking only sees prebuilt agents; a factory or a
 * `prepareCall` hook can still install tools we never saw. Once headers are sent
 * the status cannot change, so a violation becomes an in-band error event.
 */
async function* guardClientTools(
  events: AsyncIterable<ProxyEvent>,
  clientTools: ToolSet,
  agentId: string,
): AsyncIterable<ProxyEvent> {
  for await (const event of events) {
    if (event.type === 'tool-call' || event.type === 'tool-input-start') {
      const violation = assertClientToolsOnly([event.toolName], clientTools, agentId)
      if (violation !== undefined) {
        yield { type: 'error', failure: violation }
        return
      }
    }
    yield event
  }
}
