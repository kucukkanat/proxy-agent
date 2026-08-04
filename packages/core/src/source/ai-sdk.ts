import type { ModelMessage } from 'ai'
import type { ProxyFailure } from '../failure'
import type { ProxyEvent } from '../turn/event'
import { normalize } from '../turn/normalize'
import type { AgentResolver, ProxiedAgent, RequestContext } from '../types'
import type { AgentSource } from './source'

/** The literal text `standardizePrompt` throws when it sees a system message. */
const SYSTEM_REJECTED = 'System messages are not allowed in the prompt or messages fields'

const resolve = async (resolver: AgentResolver, context: RequestContext): Promise<ProxiedAgent> =>
  typeof resolver === 'function' ? await resolver(context) : resolver

/**
 * Rewrites the SDK's system-message rejection into something actionable.
 *
 * Every OpenAI and Anthropic client puts the system prompt in the message list,
 * but `allowSystemInMessages` defaults to `false`, so an agent built without it
 * rejects essentially every real request — with a message that says nothing
 * about how to fix it. This is the guardrail; it is why the proxy does not need
 * to own agent construction.
 */
const explain = (failure: ProxyFailure, agentId: string): ProxyFailure => {
  if (failure.kind !== 'agent-failed' || !failure.message.includes(SYSTEM_REJECTED)) return failure
  return {
    kind: 'agent-failed',
    message:
      `Agent "${agentId}" rejects system messages, but the client sent a system prompt. ` +
      `Construct it with allowSystemInMessages: true — every OpenAI and Anthropic client ` +
      `puts the system prompt in the message list.`,
  }
}

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === 'string' ? error : JSON.stringify(error)

/**
 * Adapts an AI SDK agent — or a factory producing one per request — to the port.
 *
 * Client system/developer blocks are put back at the head of `messages` as system
 * messages, which is the SDK's own lossless representation and preserves the
 * caller's ordering.
 */
export const fromAiSdkAgent = (resolver: AgentResolver): AgentSource => ({
  kind: 'ai-sdk',
  async *run(context: RequestContext): AsyncIterable<ProxyEvent> {
    const messages: ModelMessage[] = [...context.instructions, ...context.messages]

    let stream: AsyncIterable<ProxyEvent>
    try {
      const agent = await resolve(resolver, context)
      const result = await agent.stream({ messages, abortSignal: context.signal })
      stream = mapParts(result.fullStream, context.agentId)
    } catch (error) {
      // A synchronous rejection (bad prompt shape, a throwing factory) never
      // reaches the stream, so it has to be surfaced explicitly.
      yield {
        type: 'error',
        failure: explain({ kind: 'agent-failed', message: describe(error) }, context.agentId),
      }
      return
    }

    yield* stream
  },
})

async function* mapParts(
  parts: AsyncIterable<Parameters<typeof normalize>[0]>,
  agentId: string,
): AsyncIterable<ProxyEvent> {
  for await (const part of parts) {
    const event = normalize(part)
    if (event === undefined) continue
    yield event.type === 'error' ? { ...event, failure: explain(event.failure, agentId) } : event
  }
}
