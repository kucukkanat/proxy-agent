/**
 * Every way a request can fail, modelled in the type system.
 *
 * These are *expected* failures — they travel as values, never as exceptions.
 * Only genuinely unexpected throws reach the top boundary and become
 * `agent-failed`.
 */
export type ProxyFailure =
  | { readonly kind: 'unauthorized' }
  | { readonly kind: 'not-found'; readonly path: string }
  | { readonly kind: 'invalid-request'; readonly pointer: string; readonly message: string }
  | { readonly kind: 'unknown-model'; readonly model: string }
  | {
      readonly kind: 'server-tools-in-client-mode'
      readonly agentId: string
      readonly names: readonly string[]
    }
  | { readonly kind: 'tool-name-collision'; readonly names: readonly string[] }
  | { readonly kind: 'unsupported'; readonly feature: string }
  | { readonly kind: 'agent-failed'; readonly message: string }

export const statusOf = (failure: ProxyFailure): number => {
  switch (failure.kind) {
    case 'unauthorized':
      return 401
    case 'not-found':
    case 'unknown-model':
      return 404
    case 'invalid-request':
    case 'tool-name-collision':
    case 'unsupported':
      return 400
    case 'server-tools-in-client-mode':
    case 'agent-failed':
      return 500
  }
}

export const messageOf = (failure: ProxyFailure): string => {
  switch (failure.kind) {
    case 'unauthorized':
      return 'Incorrect API key provided.'
    case 'not-found':
      return `Unknown request URL: ${failure.path}`
    case 'invalid-request':
      return failure.message
    case 'unknown-model':
      return `The model \`${failure.model}\` does not exist or you do not have access to it.`
    case 'server-tools-in-client-mode':
      return `Agent \`${failure.agentId}\` is configured for client tool mode but invoked tools it owns: ${failure.names.join(', ')}.`
    case 'tool-name-collision':
      return `Duplicate tool names in request: ${failure.names.join(', ')}.`
    case 'unsupported':
      return `Unsupported: ${failure.feature}.`
    case 'agent-failed':
      return failure.message
  }
}

/** OpenAI's `error.type` discriminator. */
const openaiType = (failure: ProxyFailure): string => {
  switch (failure.kind) {
    case 'unauthorized':
      return 'invalid_request_error'
    case 'not-found':
    case 'unknown-model':
      return 'invalid_request_error'
    case 'invalid-request':
    case 'tool-name-collision':
    case 'unsupported':
      return 'invalid_request_error'
    case 'server-tools-in-client-mode':
    case 'agent-failed':
      return 'server_error'
  }
}

const openaiCode = (failure: ProxyFailure): string | null => {
  switch (failure.kind) {
    case 'unauthorized':
      return 'invalid_api_key'
    case 'unknown-model':
      return 'model_not_found'
    default:
      return null
  }
}

/** Anthropic's `error.type`, keyed by status exactly as the real API does. */
const anthropicType = (failure: ProxyFailure): string => {
  switch (statusOf(failure)) {
    case 400:
      return 'invalid_request_error'
    case 401:
      return 'authentication_error'
    case 404:
      return 'not_found_error'
    default:
      return 'api_error'
  }
}

export interface OpenAIErrorBody {
  readonly error: {
    readonly message: string
    readonly type: string
    readonly param: string | null
    readonly code: string | null
  }
}

export interface AnthropicErrorBody {
  readonly type: 'error'
  readonly error: { readonly type: string; readonly message: string }
  readonly request_id: string
}

export const toOpenAIError = (failure: ProxyFailure): OpenAIErrorBody => ({
  error: {
    message: messageOf(failure),
    type: openaiType(failure),
    param: failure.kind === 'invalid-request' ? failure.pointer : null,
    code: openaiCode(failure),
  },
})

export const toAnthropicError = (failure: ProxyFailure, requestId: string): AnthropicErrorBody => ({
  type: 'error',
  error: { type: anthropicType(failure), message: messageOf(failure) },
  request_id: requestId,
})
