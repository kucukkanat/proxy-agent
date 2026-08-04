import type { ModelMessage } from 'ai'
import { toMessage } from './anthropic/collect'
import { ingestMessages } from './anthropic/ingest'
import { toAnthropicStream } from './anthropic/stream'
import { type ProxyFailure, statusOf, toAnthropicError, toOpenAIError } from './failure'
import { findModel, listModels, wantsAnthropicShape } from './models'
import { toChatCompletion } from './openai/collect'
import { ingestChatCompletion } from './openai/ingest'
import { toOpenAIStream } from './openai/stream'
import { buildRegistry, type Registry } from './registry'
import { toResponse } from './responses/collect'
import { ingestResponses } from './responses/ingest'
import { toResponsesStream } from './responses/stream'
import { matchRoute, type Route, surfaceOf } from './router'
import { memoryResponseStore, type ResponseStore } from './store'
import { fold } from './turn/fold'
import { prepareTurn } from './turn/prepare'
import type { AgentProxy, AgentProxyConfig, Authorize, ProxyWarning } from './types'
import { warningBody, warningHeader } from './warnings'
import { frameOf, SSE_HEADERS, toEventStream, type WireFrame } from './wire/frame'
import { newCompletionId, newMessageId, newRequestId, newResponseId, nowSeconds } from './wire/ids'

export type { ProxyFailure } from './failure'
export type { ModelEntry, ModelListBody } from './models'
export { fromAiSdkAgent } from './source/ai-sdk'
export type { AgentSource } from './source/source'
export { memoryResponseStore, type ResponseStore, type StoredResponse } from './store'
export type { ProxyEvent } from './turn/event'
export type {
  AgentEntry,
  AgentProxy,
  AgentProxyConfig,
  AgentResolver,
  Authorize,
  CountTokensInput,
  ProxiedAgent,
  ProxyWarning,
  RequestContext,
  Surface,
  ToolMode,
} from './types'

const DEFAULTS = {
  basePath: '/v1',
  agentPathPrefix: '/agents',
} as const

const CORS_HEADERS: Readonly<Record<string, string>> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers':
    'authorization, content-type, x-api-key, anthropic-version, anthropic-beta, x-agent-proxy-agent',
  'access-control-max-age': '86400',
}

const json = (body: unknown, status: number, headers: Readonly<Record<string, string>>): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...CORS_HEADERS, ...headers },
  })

const failureResponse = (failure: ProxyFailure, anthropic: boolean): Response => {
  const status = statusOf(failure)
  if (anthropic) {
    const requestId = newRequestId()
    return json(toAnthropicError(failure, requestId), status, { 'request-id': requestId })
  }
  return json(toOpenAIError(failure), status, {})
}

const isAuthorized = async (authorize: Authorize, request: Request): Promise<boolean> =>
  authorize === 'public' ? true : await authorize(request)

/** Routes that carry no surface of their own fall back to sniffing the client. */
const prefersAnthropic = (route: Route | undefined, request: Request): boolean => {
  const surface = route === undefined ? undefined : surfaceOf(route)
  if (surface !== undefined) return surface === 'anthropic'
  return wantsAnthropicShape(request)
}

export function createAgentProxy(config: AgentProxyConfig): AgentProxy {
  const registry = buildRegistry(config.agents)
  // Only /v1/responses is stateful; the other two surfaces resend the whole
  // transcript every turn.
  const store = config.responseStore ?? memoryResponseStore()
  const basePath = config.basePath ?? DEFAULTS.basePath
  const agentPathPrefix = config.agentPathPrefix ?? DEFAULTS.agentPathPrefix
  // Stable for the process lifetime: `created` should not drift between two
  // listings of the same unchanged model set.
  const createdAt = Math.floor(Date.now() / 1000)

  return async function agentProxy(request: Request): Promise<Response> {
    const url = new URL(request.url)

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }

    const match = matchRoute(request.method, url.pathname, { basePath, agentPathPrefix })
    if (match === undefined) {
      return failureResponse(
        { kind: 'not-found', path: url.pathname },
        prefersAnthropic(undefined, request),
      )
    }

    const anthropic = prefersAnthropic(match.route, request)

    // A liveness probe must not require credentials — Claude Code sends one at
    // startup before it has decided anything about auth.
    if (match.route.kind === 'probe') {
      return new Response(null, { status: 200, headers: CORS_HEADERS })
    }

    if (!(await isAuthorized(config.authorize, request))) {
      return failureResponse({ kind: 'unauthorized' }, anthropic)
    }

    // The path prefix wins outright over `model`, which is the whole point: it
    // is the escape hatch for clients whose model id cannot be changed.
    if (match.agentId !== undefined && registry.get(match.agentId) === undefined) {
      return failureResponse({ kind: 'unknown-model', model: match.agentId }, anthropic)
    }

    switch (match.route.kind) {
      case 'models':
        return json(listModels(registry, createdAt, anthropic), 200, {})

      case 'model': {
        const entry = findModel(registry, match.route.id, createdAt, anthropic)
        return entry === undefined
          ? failureResponse({ kind: 'unknown-model', model: match.route.id }, anthropic)
          : json(entry, 200, {})
      }

      case 'count-tokens': {
        // Omitting the endpoint is safe — Claude Code then estimates locally.
        // Returning a wrong shape is worse than returning 404.
        const count = config.countTokens
        if (count === undefined) {
          return failureResponse({ kind: 'not-found', path: url.pathname }, anthropic)
        }
        const parsed = ingestMessages(await request.json().catch(() => undefined))
        if (parsed.isErr()) return failureResponse(parsed.error, true)
        // The response is EXACTLY `{"input_tokens": N}` — no envelope, no
        // output_tokens. A wrong shape is worse than a 404.
        return json(
          {
            input_tokens: await count({
              model: parsed.value.model,
              instructions: parsed.value.instructions,
              messages: parsed.value.messages,
            }),
          },
          200,
          {},
        )
      }

      case 'chat-completions':
        return chatCompletions(request, registry, match.agentId, inferenceOptions(config))

      case 'messages':
        return messages(request, registry, match.agentId, inferenceOptions(config))

      case 'responses':
        return responses(request, registry, match.agentId, inferenceOptions(config), store)
    }
  }
}

interface InferenceOptions {
  readonly heartbeatMs: number
  readonly timeoutMs: number
  readonly warningsInBody: boolean
  readonly onWarning: ((warning: ProxyWarning) => void) | undefined
}

const inferenceOptions = (config: AgentProxyConfig): InferenceOptions => ({
  heartbeatMs: config.heartbeatMs ?? 5_000,
  timeoutMs: config.timeoutMs ?? 600_000,
  warningsInBody: config.warningsInBody ?? true,
  onWarning: config.onWarning,
})

/** Attaches warnings to a JSON body when body-warnings are enabled. */
const withWarnings = (body: object, warnings: readonly ProxyWarning[], enabled: boolean): object =>
  enabled && warnings.length > 0 ? { ...body, warnings: warningBody(warnings) } : body

const streamResponse = (
  frames: AsyncIterable<WireFrame>,
  heartbeat: WireFrame,
  options: InferenceOptions,
  request: Request,
  warnings: readonly ProxyWarning[],
  extraHeaders: Readonly<Record<string, string>> = {},
): Response =>
  new Response(
    toEventStream(frames, {
      heartbeat,
      heartbeatMs: options.heartbeatMs,
      signal: request.signal,
    }),
    {
      headers: {
        ...SSE_HEADERS,
        ...CORS_HEADERS,
        ...warningHeader(warnings),
        ...extraHeaders,
      },
    },
  )

async function chatCompletions(
  request: Request,
  registry: Registry,
  pathAgentId: string | undefined,
  options: InferenceOptions,
): Promise<Response> {
  const ingested = ingestChatCompletion(await request.json().catch(() => undefined))
  if (ingested.isErr()) return failureResponse(ingested.error, false)
  const decoded = ingested.value

  const prepared = prepareTurn({
    request,
    registry,
    pathAgentId,
    surface: 'openai-chat',
    decoded,
    onWarning: options.onWarning,
    timeoutMs: options.timeoutMs,
  })
  if (prepared.isErr()) return failureResponse(prepared.error, false)
  const turn = prepared.value

  const chunkContext = {
    id: newCompletionId(),
    // Echo the model string the client sent, not our agent id — clients match on it.
    model: decoded.model,
    created: nowSeconds(),
    includeUsage: decoded.includeUsage,
  }

  if (!decoded.stream) {
    // Non-streaming is the FOLD of the very same events the streaming path
    // renders incrementally — one code path, so the two cannot drift.
    const body = toChatCompletion(await fold(turn.events), chunkContext)
    if (body.isErr()) return failureResponse(body.error, false)
    return json(
      withWarnings(body.value, turn.warnings, options.warningsInBody),
      200,
      warningHeader(turn.warnings),
    )
  }

  return streamResponse(
    toOpenAIStream(turn.events, chunkContext),
    // A chunk with no choices is inert for every OpenAI SSE parser.
    frameOf({ object: 'chat.completion.chunk', choices: [] }),
    options,
    request,
    turn.warnings,
  )
}

async function messages(
  request: Request,
  registry: Registry,
  pathAgentId: string | undefined,
  options: InferenceOptions,
): Promise<Response> {
  const ingested = ingestMessages(await request.json().catch(() => undefined))
  if (ingested.isErr()) return failureResponse(ingested.error, true)
  const decoded = ingested.value

  const prepared = prepareTurn({
    request,
    registry,
    pathAgentId,
    surface: 'anthropic',
    decoded,
    onWarning: options.onWarning,
    timeoutMs: options.timeoutMs,
  })
  if (prepared.isErr()) return failureResponse(prepared.error, true)
  const turn = prepared.value

  const requestId = newRequestId()
  const messageContext = {
    id: newMessageId(),
    model: decoded.model,
    // Unsigned thinking blocks are rejected on replay, so they are dropped
    // rather than forged.
    reasoning: 'signed-only' as const,
  }

  if (!decoded.stream) {
    const body = toMessage(await fold(turn.events), messageContext)
    if (body.isErr()) return failureResponse(body.error, true)
    return json(withWarnings(body.value, turn.warnings, options.warningsInBody), 200, {
      'request-id': requestId,
    })
  }

  return streamResponse(
    toAnthropicStream(turn.events, messageContext),
    // Anthropic's own keepalive is a named `ping` event.
    frameOf({ type: 'ping' }, 'ping'),
    options,
    request,
    turn.warnings,
    { 'request-id': requestId },
  )
}

async function responses(
  request: Request,
  registry: Registry,
  pathAgentId: string | undefined,
  options: InferenceOptions,
  store: ResponseStore,
): Promise<Response> {
  const ingested = ingestResponses(await request.json().catch(() => undefined))
  if (ingested.isErr()) return failureResponse(ingested.error, false)
  const decoded = ingested.value

  // `previous_response_id` means "continue from that reply", so the stored
  // transcript is prepended to whatever the client just sent.
  let history: readonly ModelMessage[] = decoded.messages
  if (decoded.previousResponseId !== undefined) {
    const previous = await store.get(decoded.previousResponseId)
    if (previous === undefined) {
      return failureResponse(
        {
          kind: 'invalid-request',
          pointer: 'previous_response_id',
          message: `Response with id '${decoded.previousResponseId}' not found.`,
        },
        false,
      )
    }
    history = [...previous.messages, ...decoded.messages]
  }

  const prepared = prepareTurn({
    request,
    registry,
    pathAgentId,
    surface: 'openai-responses',
    decoded: { ...decoded, messages: history },
    onWarning: options.onWarning,
    timeoutMs: options.timeoutMs,
  })
  if (prepared.isErr()) return failureResponse(prepared.error, false)
  const turn = prepared.value

  const context = { id: newResponseId(), model: decoded.model, createdAt: nowSeconds() }

  const remember = async (text: string): Promise<void> => {
    if (!decoded.store) return
    await store.set({
      id: context.id,
      agentId: turn.agentId,
      messages: [...history, { role: 'assistant', content: text }],
      createdAt: context.createdAt,
    })
  }

  if (!decoded.stream) {
    const folded = await fold(turn.events)
    const body = toResponse(folded, context)
    if (body.isErr()) return failureResponse(body.error, false)
    await remember(folded.text)
    return json(
      withWarnings(body.value, turn.warnings, options.warningsInBody),
      200,
      warningHeader(turn.warnings),
    )
  }

  return streamResponse(
    persistOnComplete(toResponsesStream(turn.events, context), remember),
    frameOf({ type: 'response.ping' }, 'response.ping'),
    options,
    request,
    turn.warnings,
  )
}

/**
 * Persists the turn once the stream has produced its final text.
 *
 * Done by observing the frames rather than folding separately, so the stored
 * transcript is exactly what the client received.
 */
async function* persistOnComplete(
  frames: AsyncIterable<WireFrame>,
  remember: (text: string) => Promise<void>,
): AsyncIterable<WireFrame> {
  let text = ''
  for await (const frame of frames) {
    if (frame.event === 'response.output_text.delta') {
      const parsed = JSON.parse(frame.data) as { delta?: unknown }
      if (typeof parsed.delta === 'string') text += parsed.delta
    }
    yield frame
  }
  await remember(text)
}
