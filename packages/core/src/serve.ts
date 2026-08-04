import type { AgentProxy } from './types'

export interface ServeOptions {
  readonly port?: number
  readonly hostname?: string
}

export interface RunningServer {
  readonly url: string
  stop(): void | Promise<void>
}

interface BunGlobal {
  serve(options: { port?: number; hostname?: string; fetch: AgentProxy; idleTimeout?: number }): {
    url: URL
    stop(closeActiveConnections?: boolean): void
  }
}

interface DenoGlobal {
  serve(
    options: { port?: number; hostname?: string },
    handler: AgentProxy,
  ): { addr: { hostname: string; port: number }; shutdown(): Promise<void> }
}

const runtime = globalThis as typeof globalThis & {
  Bun?: BunGlobal
  Deno?: DenoGlobal
}

/**
 * Boots a standalone server on Bun or Deno.
 *
 * This is a convenience, not the integration point: `createAgentProxy` already
 * returns a fetch handler, which is what Hono, Next.js and Cloudflare want
 * directly. Node needs a bridge, which lives in `@agent-proxy/node`.
 */
export const serve = (proxy: AgentProxy, options: ServeOptions = {}): RunningServer => {
  const { Bun, Deno } = runtime

  if (Bun !== undefined) {
    const server = Bun.serve({
      ...options,
      fetch: proxy,
      // Bun's 10s default silently kills a stream that thinks for longer than
      // that before its first token. Streaming responses must opt out entirely.
      idleTimeout: 0,
    })
    return { url: server.url.origin, stop: () => server.stop(true) }
  }

  if (Deno !== undefined) {
    const server = Deno.serve(options, proxy)
    return {
      url: `http://${server.addr.hostname}:${server.addr.port}`,
      stop: () => server.shutdown(),
    }
  }

  throw new Error(
    'serve() supports Bun and Deno. On Node, use `toNodeHandler` from @agent-proxy/node; ' +
      'elsewhere pass the proxy straight to your framework — it is already a fetch handler.',
  )
}
