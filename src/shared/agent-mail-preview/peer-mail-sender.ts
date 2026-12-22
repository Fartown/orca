import { parseOrcaSessionAddress } from '../agent-session/identity/orca-session-address'
import type { AgentMessageSender } from '../agent-session/journal/agent-session-message-source'
import { pairedLabelParts } from '../orchestration/mailbox/sender-address-name'

export function peerMailSenderParty(
  sender: AgentMessageSender
): AgentMessageSender['party'] | null {
  if (!sender.peerMail || sender.teammate || !sender.host) {
    return null
  }
  const { own, suffix } = pairedLabelParts(sender.party.address)
  if (suffix !== ` on ${sender.host}`) {
    return null
  }
  const orcaSessionId = parseOrcaSessionAddress(own)
  const terminalHandle = /^term_[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(own) ? own : null
  return terminalHandle || orcaSessionId ? { address: own, terminalHandle, orcaSessionId } : null
}
