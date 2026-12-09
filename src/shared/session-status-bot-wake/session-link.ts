import {
  formatOrcaSessionAddress,
  isOrcaSessionId,
  parseOrcaSessionAddress
} from '../agent-session/identity/orca-session-address'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../agent-session/identity/orca-session-address-prefix'

/** A session a Markdown link names: `orca_session_id:<id>`, with `@<server>` when it runs on a paired Orca Server. */
export type SessionLink = {
  address: string
  /** The paired server's id or name as `--environment` takes it; null on the computer showing the link. */
  environment: string | null
}

const ENVIRONMENT = /^[A-Za-z0-9_.:-]{1,200}$/

/** The session an `orca_session_id:<id>[@<server>]` link target names, else null. */
export function parseSessionLink(target: string | null | undefined): SessionLink | null {
  const [address, environment, ...rest] = (target ?? '').split('@')
  if (rest.length > 0 || !parseOrcaSessionAddress(address)) {
    return null
  }
  if (environment === undefined) {
    return { address, environment: null }
  }
  return ENVIRONMENT.test(environment) ? { address, environment } : null
}

/** A link target written as a session link, parseable or not: a mistyped one opens nothing rather than a file. */
export function isSessionLinkTarget(target: string | null | undefined): boolean {
  return target?.startsWith(ORCA_SESSION_ADDRESS_PREFIX) === true
}

/** The link a bot can paste into an item so its owner opens the session with one click; null when nothing can address it. */
export function sessionLinkMarkdown(session: {
  sessionName: string
  orcaSessionId: string | null
  environmentId: string | null
}): string | null {
  const { orcaSessionId, environmentId } = session
  if (!orcaSessionId || !isOrcaSessionId(orcaSessionId)) {
    return null
  }
  const target = `${formatOrcaSessionAddress(orcaSessionId)}${environmentId === null ? '' : `@${environmentId}`}`
  if (!parseSessionLink(target)) {
    return null
  }
  const words = session.sessionName
    .replace(/[[\]]/g, (bracket) => (bracket === '[' ? '(' : ')'))
    // A backslash would escape what follows it, even the link's closing bracket.
    .replace(/\\/g, '\\\\')
    .replace(/\s+/g, ' ')
    .trim()
  return `[${words || '会话'}](${target})`
}
