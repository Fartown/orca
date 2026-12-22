import {
  formatOrcaSessionAddress,
  isOrcaSessionId
} from '../agent-session/identity/orca-session-address'
import { printableAgentLabel } from '../orchestration/mailbox/orchestration-agent-reference'

export function sessionReferenceLabel(title: string): string {
  return printableAgentLabel(title).trim() || 'Session'
}

/** The plain text that names a picked session to the current agent; null when it has no Orca id. */
export function sessionReferenceToken(title: string, sessionId: string): string | null {
  if (!isOrcaSessionId(sessionId)) {
    return null
  }
  return `#${sessionReferenceLabel(title)} (Orca session ${formatOrcaSessionAddress(sessionId)})`
}
