import type { AgentJournalMessageItem } from '../agent-session/journal/agent-session-journal-types'

export const MENTION_MESSAGE_PREFIX = 'msg_mention_'

/** The user's words in a host-formatted mention, or empty for a pointer whose body was too large. */
export function mentionNamingText(message: AgentJournalMessageItem): string | undefined {
  const mail = message.from?.orchestration
  if (mail?.message !== 'mail-notice') {
    return undefined
  }
  const member = mail.messages.find((entry) => entry.messageId.startsWith(MENTION_MESSAGE_PREFIX))
  if (!member) {
    return undefined
  }
  const range = member.content?.body
  const block = message.blocks[0]
  return range && block?.type === 'text' ? block.text.slice(range[0], range[1]) : ''
}
