import type { ProxyEvent } from '../turn/event'
import type { RequestContext } from '../types'

/**
 * A source of agent behaviour: given a decoded request, yield canonical events.
 *
 * This is the seam that lets a structurally different runtime — one with durable
 * sessions and its own event union, like eve — sit behind the same wire surfaces
 * as an in-process AI SDK agent. The wire layer never learns which it is talking to.
 */
export interface AgentSource {
  /** Identifies the runtime in diagnostics and in failures like `tool-mode-unsupported`. */
  readonly kind: string
  run(context: RequestContext): AsyncIterable<ProxyEvent>
}

export const isAgentSource = (value: unknown): value is AgentSource =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as AgentSource).kind === 'string' &&
  typeof (value as AgentSource).run === 'function'
