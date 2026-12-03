import { readAnswerSenderSnapshot } from '../../shared/agent-session/journal/answer-sender-snapshot'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import type { MentionParty } from './mention-parties'

import { MENTION_MESSAGE_PREFIX } from '../../shared/workspace-session-mentions/mention-naming-text'
export { MENTION_MESSAGE_PREFIX }

export function mentionSenderSnapshot(source: MentionParty): string {
  return JSON.stringify({
    version: 1,
    sender: {
      name: source.title,
      party: {
        address: source.address,
        terminalHandle: source.address.startsWith('term_') ? source.address : null,
        orcaSessionId: source.sessionId
      }
    }
  })
}

export function mentionSenderName(message: MessageRow): string | null {
  if (!message.id.startsWith(MENTION_MESSAGE_PREFIX)) {
    return null
  }
  const saved = readAnswerSenderSnapshot(message.answer_sender_snapshot)
  return saved?.party.address === message.from_handle ? saved.name : null
}
