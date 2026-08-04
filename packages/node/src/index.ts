import type { IncomingMessage, ServerResponse } from 'node:http'
import { getRequestListener } from '@hono/node-server'

export type FetchHandler = (request: Request) => Promise<Response>

export interface NodeHandlerOptions {
  /**
   * Node's HTTP/1.1 responses need explicit chunked encoding or `@hono/node-server`
   * buffers small SSE bodies and adds a `Content-Length`. Disable only if a proxy
   * in front of you objects.
   *
   * @default true
   */
  readonly chunkedStreaming?: boolean
}

/**
 * Bridges a fetch handler onto `node:http`.
 *
 * Two Node-specific hazards are handled here rather than left to the caller:
 *
 * 1. `@hono/node-server` buffers small SSE bodies and auto-adds `Content-Length`,
 *    which stalls streaming and causes HTTP/2 `PROTOCOL_ERROR`. Setting
 *    `transfer-encoding: chunked` fixes it — but that header is ILLEGAL on
 *    HTTP/2, so it is only set for HTTP/1.1.
 * 2. `overrideGlobalObjects: false`, because the default monkey-patches global
 *    `Request`/`Response` for the whole process — a surprising side effect for a
 *    library to impose on its host.
 */
export const toNodeHandler = (
  handler: FetchHandler,
  options: NodeHandlerOptions = {},
): ((request: IncomingMessage, response: ServerResponse) => void) => {
  const chunked = options.chunkedStreaming ?? true

  return (incoming, response) => {
    // Only SSE responses get chunked encoding. Applying it to every response —
    // including ordinary JSON bodies — produces a malformed HTTP response.
    const wrapped: FetchHandler = async (request) => {
      const result = await handler(request)
      const isEventStream =
        result.headers.get('content-type')?.startsWith('text/event-stream') === true
      if (!chunked || !isEventStream || incoming.httpVersionMajor !== 1) return result

      const headers = new Headers(result.headers)
      headers.set('transfer-encoding', 'chunked')
      return new Response(result.body, {
        status: result.status,
        statusText: result.statusText,
        headers,
      })
    }

    void getRequestListener(wrapped, { overrideGlobalObjects: false })(incoming, response)
  }
}
