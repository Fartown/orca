// A local event's run adopts its new chat in memory only, so after a restart its opener is the
// sole proof that the thread heard the turn the quit cut.
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { readAutomationRunMessage } from '../../shared/automations/automation-run-message'
import { isLocalConversation } from '../../shared/local-event-sources/local-conversation'
import type { LinkedConversation } from '../external-conversations/external-conversation-links'

export function localRunOpenedTurn(
  { link }: LinkedConversation,
  opener: AgentJournalRenderItem | null | undefined
): boolean {
  const body = opener?.body
  if (body?.kind !== 'message' || body.origin !== 'automation-run') {
    return false
  }
  if (link.bot?.kind !== 'bot' || !isLocalConversation(link)) {
    return false
  }
  const run = readAutomationRunMessage(body.automationRun)
  return run?.trigger === 'event' && run.event?.source === link.source && !run.event.replayed
}
