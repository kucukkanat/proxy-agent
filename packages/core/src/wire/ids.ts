/**
 * Wire ids.
 *
 * OpenAI rejects tool-call ids longer than 40 characters (vLLM's 46-char
 * `chatcmpl-tool-{uuid}` is a filed interop failure), and clients pattern-match
 * on the `call_` / `toolu_` prefixes, so both the length cap and the prefixes
 * are load-bearing rather than cosmetic.
 */
const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const MAX_TOOL_ID = 40

const randomSuffix = (length: number): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  let out = ''
  for (const byte of bytes) out += ALPHABET[byte % ALPHABET.length]
  return out
}

export const newCompletionId = (): string => `chatcmpl-${randomSuffix(24)}`
export const newMessageId = (): string => `msg_${randomSuffix(24)}`
export const newResponseId = (): string => `resp_${randomSuffix(24)}`
export const newRequestId = (): string => `req_${randomSuffix(24)}`

/**
 * Echoes the agent's tool-call id back when it already fits, so a client can
 * correlate what it sees with what it later sends back. Correspondence only has
 * to hold within one request's history, so truncating an over-long id is safe.
 */
export const toolCallId = (agentId: string, prefix: 'call_' | 'toolu_'): string => {
  const candidate = agentId.startsWith(prefix) ? agentId : `${prefix}${agentId}`
  return candidate.length <= MAX_TOOL_ID ? candidate : candidate.slice(0, MAX_TOOL_ID)
}

/** Epoch SECONDS. A millisecond value renders as the year 57000 in OpenAI clients. */
export const nowSeconds = (): number => Math.floor(Date.now() / 1000)
