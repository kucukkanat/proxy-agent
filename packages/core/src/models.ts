import type { Registry } from './registry'

/**
 * `GET {base}/models` is claimed by BOTH surfaces at the same path with
 * structurally different envelopes, so we emit a superset that satisfies both:
 * OpenAI reads `object`/`data[].id`/`created`/`owned_by`; Anthropic reads
 * `data[].id`/`display_name` plus `first_id`/`last_id`/`has_more`.
 *
 * Only the *id form* has to differ, because Anthropic clients discard any model
 * whose id does not start with `claude` or `anthropic` — so an agent named
 * `coder` would silently never appear in Claude Code's picker.
 */
export interface ModelEntry {
  readonly id: string
  readonly object: 'model'
  readonly type: 'model'
  readonly created: number
  readonly created_at: string
  readonly owned_by: string
  readonly display_name: string
}

export interface ModelListBody {
  readonly object: 'list'
  readonly data: readonly ModelEntry[]
  readonly has_more: false
  readonly first_id: string | null
  readonly last_id: string | null
}

/**
 * Anthropic clients announce themselves: the SDK always sends `anthropic-version`,
 * and Claude Code's discovery request sends `x-api-key`. OpenAI clients send
 * neither.
 */
export const wantsAnthropicShape = (request: Request): boolean =>
  request.headers.has('anthropic-version') || request.headers.has('x-api-key')

const entryOf = (id: string, displayName: string, createdAt: number): ModelEntry => ({
  id,
  object: 'model',
  type: 'model',
  // Epoch SECONDS. A millisecond value renders as the year 57000 in OpenAI clients.
  created: createdAt,
  created_at: new Date(createdAt * 1000).toISOString(),
  owned_by: 'agent-proxy',
  display_name: displayName,
})

export const listModels = (
  registry: Registry,
  createdAt: number,
  anthropic: boolean,
): ModelListBody => {
  const data = registry.ids.map((id) => {
    const entry = registry.get(id)
    const wireId = anthropic ? registry.anthropicId(id) : id
    return entryOf(wireId, entry?.displayName ?? id, createdAt)
  })
  return {
    object: 'list',
    data,
    has_more: false,
    first_id: data[0]?.id ?? null,
    last_id: data.at(-1)?.id ?? null,
  }
}

export const findModel = (
  registry: Registry,
  id: string,
  createdAt: number,
  anthropic: boolean,
): ModelEntry | undefined => {
  const resolved = registry.byModel(id)
  if (resolved === undefined) return undefined
  const wireId = anthropic ? registry.anthropicId(resolved.id) : resolved.id
  return entryOf(wireId, resolved.entry.displayName ?? resolved.id, createdAt)
}
