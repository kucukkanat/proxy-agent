/** Node's http server, via the fetch-handler bridge. */
import { createServer } from 'node:http'
import { createAgentProxy } from '@agent-proxy/core'
import { toNodeHandler } from '@agent-proxy/node'
import { scriptedModel } from '@agent-proxy/testkit'
import { ToolLoopAgent } from 'ai'

const proxy = createAgentProxy({
  agents: {
    coder: {
      // A FACTORY: each request gets a fresh scripted model. A shared instance
      // would be exhausted after the first request.
      agent: () =>
        new ToolLoopAgent({
          allowSystemInMessages: true,
          model: scriptedModel({ steps: [{ parts: [{ type: 'text', text: 'Hi from Node.' }] }] }),
        }),
      toolMode: 'server',
    },
  },
  authorize: 'public',
})

const port = Number(process.env['PORT'] ?? 3000)
createServer(toNodeHandler(proxy)).listen(port, () => {
  console.log(`agent-proxy listening on http://localhost:${port}`)
})
