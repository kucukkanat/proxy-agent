import { isAgentSource } from './source/source'
import type { AgentEntry, AgentResolver, ProxiedAgent } from './types'

/** Anthropic clients hide any model whose id does not start with these. */
const ANTHROPIC_PREFIX = 'claude-'

export interface ResolvedAgent {
  readonly id: string
  readonly entry: AgentEntry
}

export interface Registry {
  readonly ids: readonly string[]
  readonly get: (id: string) => AgentEntry | undefined
  /** Resolves a client-supplied `model` string. Returns undefined rather than guessing. */
  readonly byModel: (model: string) => ResolvedAgent | undefined
  /** The id advertised on the Anthropic surface, which must look like a Claude model. */
  readonly anthropicId: (id: string) => string
}

const isFactory = (
  agent: AgentResolver | { kind: string },
): agent is Extract<AgentResolver, (...args: never[]) => unknown> => typeof agent === 'function'

/**
 * Client tool mode requires the agent to *receive* tools, and `Agent.stream()`
 * has no `tools` parameter — so tools must be present at construction. A
 * prebuilt instance that already owns tools can therefore never satisfy client
 * mode, and we can say so at boot instead of at 3am.
 *
 * Factories are exempt: they build the agent per request, after we have handed
 * them the client's tools. The per-request subset invariant catches the rest.
 */
const assertToolModeSatisfiable = (id: string, entry: AgentEntry): void => {
  // A non-AI-SDK source (eve) can never accept caller tools: its send payload
  // has no `tools` field at all, so client mode is rejected outright.
  if (isAgentSource(entry.agent)) {
    if (entry.toolMode === 'client') {
      throw new Error(
        `agent "${id}" is registered with toolMode: 'client', but the "${entry.agent.kind}" source ` +
          `cannot accept caller-supplied tools. Register it with toolMode: 'server'.`,
      )
    }
    return
  }
  if (entry.toolMode !== 'client' || isFactory(entry.agent)) return
  const owned = Object.keys((entry.agent as ProxiedAgent).tools)
  if (owned.length === 0) return
  throw new Error(
    `agent "${id}" is registered with toolMode: 'client' but is a prebuilt agent owning tools [${owned.join(', ')}]. ` +
      `Client mode uses only the caller's tools. Either register it with toolMode: 'server', or pass a factory ` +
      `(ctx) => Agent so the caller's tools can be merged in at construction.`,
  )
}

export const buildRegistry = (agents: Readonly<Record<string, AgentEntry>>): Registry => {
  const ids = Object.keys(agents)
  if (ids.length === 0)
    throw new Error('createAgentProxy: `agents` must contain at least one entry.')

  // model string -> agent id. Built once; ambiguity is a configuration error,
  // not something to resolve by precedence at request time.
  const index = new Map<string, string>()
  const claim = (model: string, id: string): void => {
    const existing = index.get(model)
    if (existing !== undefined && existing !== id) {
      throw new Error(
        `createAgentProxy: model "${model}" is claimed by both "${existing}" and "${id}".`,
      )
    }
    index.set(model, id)
  }

  for (const [id, entry] of Object.entries(agents)) {
    assertToolModeSatisfiable(id, entry)
    claim(id, id)
    // Accept the Anthropic-facing form too, so a client that discovered
    // `claude-<id>` can send it straight back.
    if (!id.startsWith(ANTHROPIC_PREFIX)) claim(`${ANTHROPIC_PREFIX}${id}`, id)
    for (const alias of entry.aliases ?? []) claim(alias, id)
  }

  return {
    ids,
    get: (id) => agents[id],
    byModel: (model) => {
      const id = index.get(model)
      if (id === undefined) return undefined
      const entry = agents[id]
      return entry === undefined ? undefined : { id, entry }
    },
    anthropicId: (id) => (id.startsWith(ANTHROPIC_PREFIX) ? id : `${ANTHROPIC_PREFIX}${id}`),
  }
}
