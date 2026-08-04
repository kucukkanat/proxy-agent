import type { ModelMessage } from 'ai'

export interface StoredResponse {
  readonly id: string
  readonly agentId: string
  /** The full transcript as of the end of this response, ready to continue from. */
  readonly messages: readonly ModelMessage[]
  readonly createdAt: number
}

/**
 * Backing store for the Responses API's `store` / `previous_response_id`.
 *
 * The other two surfaces are stateless — the client resends the whole
 * transcript every turn — so this exists solely for `/v1/responses`. It is an
 * injected dependency rather than a module global so the core stays pure and
 * tests need no mocking.
 */
export interface ResponseStore {
  get(id: string): PromiseLike<StoredResponse | undefined>
  set(value: StoredResponse): PromiseLike<void>
  delete(id: string): PromiseLike<void>
}

export interface MemoryStoreOptions {
  /** Evict the oldest entries past this count. @default 1000 */
  readonly maxEntries?: number
}

/**
 * In-memory default, so `/v1/responses` works on first run.
 *
 * Deliberately bounded: an unbounded map behind a public endpoint is a memory
 * leak an attacker controls. Note this is per-process — a multi-process
 * deployment needs a shared store, or `previous_response_id` will miss whenever
 * a follow-up lands on a different instance.
 */
export const memoryResponseStore = (options: MemoryStoreOptions = {}): ResponseStore => {
  const maxEntries = options.maxEntries ?? 1000
  const entries = new Map<string, StoredResponse>()

  return {
    get: (id) => Promise.resolve(entries.get(id)),
    set: (value) => {
      entries.set(value.id, value)
      // Map preserves insertion order, so the first key is the oldest.
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next()
        if (oldest.done === true) break
        entries.delete(oldest.value)
      }
      return Promise.resolve()
    },
    delete: (id) => {
      entries.delete(id)
      return Promise.resolve()
    },
  }
}
