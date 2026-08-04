import type { ProxyWarning } from './types'

export const WARNING_HEADER = 'x-agent-proxy-warning'

const describe = (warning: ProxyWarning): string => {
  switch (warning.kind) {
    case 'client-tools-ignored':
      return `client-tools-ignored; count=${warning.toolNames.length}`
    case 'lossy-conversion':
      return `lossy-conversion; ${warning.detail}`
    case 'step-budget-exhausted':
      return 'step-budget-exhausted'
    case 'usage-incomplete':
      return 'usage-incomplete'
  }
}

/**
 * Neither wire format has a warnings field, so warnings travel two ways.
 *
 * The header is the guaranteed channel — it precedes the body, so it works
 * identically for streaming and non-streaming, and both official SDKs expose
 * response headers. The body field is the discoverable one, for whoever is
 * actually reading the response; it is opt-out because a strict-parsing client
 * could reject an unexpected key.
 */
export const warningHeader = (warnings: readonly ProxyWarning[]): Record<string, string> =>
  warnings.length === 0 ? {} : { [WARNING_HEADER]: warnings.map(describe).join(', ') }

export interface WarningBody {
  readonly kind: string
  readonly message: string
}

export const warningBody = (warnings: readonly ProxyWarning[]): readonly WarningBody[] =>
  warnings.map((warning) => ({ kind: warning.kind, message: describe(warning) }))
