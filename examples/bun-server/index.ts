/**
 * Standalone Bun server.
 *
 * Swap `scriptedModel` for a real provider (`openai('gpt-5')`, `anthropic(...)`)
 * and this is a production shape — the proxy itself does not change.
 */
import { createAgentProxy } from '@agent-proxy/core'
import { serve } from '@agent-proxy/core/serve'
import { scriptedModel } from '@agent-proxy/testkit'
import { ToolLoopAgent } from 'ai'

const model = scriptedModel({
  steps: [{ parts: [{ type: 'text', text: 'Hello from an AI SDK agent.', chunks: 4 }] }],
})

const proxy = createAgentProxy({
  agents: {
    coder: {
      agent: new ToolLoopAgent({
        allowSystemInMessages: true,
        model,
        instructions: 'You are a terse coding assistant.',
      }),
      toolMode: 'server',
      displayName: 'Coder',
      aliases: ['gpt-4o'],
    },
  },
  // Real deployments should check a credential here; `'public'` is deliberately
  // explicit so it can never happen by omission.
  authorize: 'public',
})

const server = serve(proxy, { port: Number(process.env['PORT'] ?? 3000) })
console.log(`agent-proxy listening on ${server.url}`)
console.log(`  OpenAI:    ${server.url}/v1/chat/completions`)
console.log(`  Anthropic: ${server.url}/v1/messages`)
