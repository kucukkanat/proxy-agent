import { describe, expect, test } from 'bun:test'
import { matchRoute } from '../src/router'

const options = { basePath: '/v1', agentPathPrefix: '/agents' }
const match = (method: string, path: string) => matchRoute(method, path, options)

describe('route matching', () => {
  test('matches the four inference surfaces', () => {
    expect(match('POST', '/v1/chat/completions')?.route.kind).toBe('chat-completions')
    expect(match('POST', '/v1/responses')?.route.kind).toBe('responses')
    expect(match('POST', '/v1/messages')?.route.kind).toBe('messages')
    expect(match('POST', '/v1/messages/count_tokens')?.route.kind).toBe('count-tokens')
  })

  test('matches models list and single model', () => {
    expect(match('GET', '/v1/models')?.route.kind).toBe('models')
    const single = match('GET', '/v1/models/claude-coder')?.route
    expect(single).toEqual({ kind: 'model', id: 'claude-coder' })
  })

  test('rejects wrong methods rather than mismatching them', () => {
    expect(match('GET', '/v1/chat/completions')).toBeUndefined()
    expect(match('POST', '/v1/models')).toBeUndefined()
  })

  test('unknown paths do not match', () => {
    expect(match('POST', '/v1/embeddings')).toBeUndefined()
    expect(match('POST', '/chat/completions')).toBeUndefined()
  })

  test('HEAD / is a probe', () => {
    expect(match('HEAD', '/')?.route.kind).toBe('probe')
    expect(match('HEAD', '')?.route.kind).toBe('probe')
  })

  test('trailing slashes are tolerated', () => {
    expect(match('POST', '/v1/messages/')?.route.kind).toBe('messages')
    // `/v1/models/` is the collection, not a model with an empty id.
    expect(match('GET', '/v1/models/')?.route.kind).toBe('models')
  })
})

describe('per-agent path prefix', () => {
  test('extracts the agent id and still matches the endpoint', () => {
    const result = match('POST', '/agents/coder/v1/messages')
    expect(result?.agentId).toBe('coder')
    expect(result?.route.kind).toBe('messages')
  })

  test('plain paths carry no agent id', () => {
    expect(match('POST', '/v1/messages')?.agentId).toBeUndefined()
  })

  test('a bare agent path names no endpoint', () => {
    expect(match('POST', '/agents/coder')).toBeUndefined()
    expect(match('POST', '/agents/')).toBeUndefined()
  })
})

describe('query strings are irrelevant to matching', () => {
  // Claude Code posts inference to `/v1/messages?beta=true`. matchRoute receives a
  // pathname, so this asserts the contract that callers must not pass a full URL.
  test('the pathname of a beta-flagged request still matches', () => {
    const url = new URL('https://host/v1/messages?beta=true')
    expect(match('POST', url.pathname)?.route.kind).toBe('messages')
  })

  test('a full URL string must NOT match — proof the caller has to pass pathname', () => {
    expect(match('POST', 'https://host/v1/messages?beta=true')).toBeUndefined()
  })
})
