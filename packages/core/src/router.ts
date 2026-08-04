import type { Surface } from './types'

export type Route =
  | { readonly kind: 'chat-completions'; readonly surface: 'openai-chat' }
  | { readonly kind: 'responses'; readonly surface: 'openai-responses' }
  | { readonly kind: 'messages'; readonly surface: 'anthropic' }
  | { readonly kind: 'count-tokens'; readonly surface: 'anthropic' }
  | { readonly kind: 'models' }
  | { readonly kind: 'model'; readonly id: string }
  | { readonly kind: 'probe' }

export interface RouteMatch {
  readonly route: Route
  /** Set when the request came in via the per-agent path prefix, which wins over `model`. */
  readonly agentId: string | undefined
  readonly method: string
}

export interface RouterOptions {
  readonly basePath: string
  readonly agentPathPrefix: string
}

const trimTrailingSlash = (value: string): string =>
  value.length > 1 && value.endsWith('/') ? value.slice(0, -1) : value

/** The surface a route belongs to, or undefined for surface-agnostic routes. */
export const surfaceOf = (route: Route): Surface | undefined =>
  'surface' in route ? route.surface : undefined

/**
 * Matches on the PATHNAME only.
 *
 * Claude Code posts inference to `/v1/messages?beta=true`, so any matcher that
 * considers the query string — or compares full URLs — 404s every real request.
 */
export const matchRoute = (
  method: string,
  pathname: string,
  options: RouterOptions,
): RouteMatch | undefined => {
  const path = trimTrailingSlash(pathname)

  if (method === 'HEAD' && (path === '' || path === '/')) {
    return { route: { kind: 'probe' }, agentId: undefined, method }
  }

  let rest = path
  let agentId: string | undefined

  const prefix = `${options.agentPathPrefix}/`
  if (rest.startsWith(prefix)) {
    const remainder = rest.slice(prefix.length)
    const slash = remainder.indexOf('/')
    // A bare `/agents/foo` names an agent but no endpoint — not a route.
    if (slash <= 0) return undefined
    agentId = remainder.slice(0, slash)
    rest = remainder.slice(slash)
  }

  if (!rest.startsWith(options.basePath)) return undefined
  const tail = rest.slice(options.basePath.length)

  const route = matchTail(method, tail)
  return route === undefined ? undefined : { route, agentId, method }
}

const matchTail = (method: string, tail: string): Route | undefined => {
  switch (tail) {
    case '/chat/completions':
      return method === 'POST' ? { kind: 'chat-completions', surface: 'openai-chat' } : undefined
    case '/responses':
      return method === 'POST' ? { kind: 'responses', surface: 'openai-responses' } : undefined
    case '/messages':
      return method === 'POST' ? { kind: 'messages', surface: 'anthropic' } : undefined
    case '/messages/count_tokens':
      return method === 'POST' ? { kind: 'count-tokens', surface: 'anthropic' } : undefined
    case '/models':
      return method === 'GET' ? { kind: 'models' } : undefined
  }

  const modelPrefix = '/models/'
  if (method === 'GET' && tail.startsWith(modelPrefix)) {
    const id = tail.slice(modelPrefix.length)
    return id.length === 0 ? undefined : { kind: 'model', id: decodeURIComponent(id) }
  }
  return undefined
}
