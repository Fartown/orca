import type {
  AgentMessageSender,
  OrchestrationMailContent
} from '../../shared/agent-session/journal/agent-session-message-source'
import type { NativeChatMessage } from '../../shared/native-chat/native-chat-types'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { listeningClients } from '../runtime/orchestration/federation/client-asks/client-ask-listeners'
import { structuredMailSource } from '../runtime/orchestration/mailbox/structured-mail/structured-mail-sender-source'
import {
  desktopTerminalMailHost,
  matchesTerminal,
  type MailTranscript,
  type TerminalMailHost
} from './mail-host'
import { matchTerminalMail, terminalMailNotice } from './terminal-mail-receipt'

function identifyPeer(
  host: TerminalMailHost,
  db: OrchestrationDb,
  sender: AgentMessageSender,
  rows: MessageRow[]
): AgentMessageSender {
  if (!sender.host || sender.teammate) {
    return sender
  }
  const row = rows.find((item) => item.from_handle === sender.party.address)
  const link = row && db.peerMail.getPeerMailMessage(row.id)
  if (!link || link.sender_label !== sender.party.address) {
    return sender
  }
  const peer = db.peerMail.getPeerMailConversation(link.conversation_id)
  if (!peer) {
    return sender
  }
  const clients =
    peer.role === 'peer'
      ? listeningClients(host, sender.host).filter(
          (client) => !client.sharedBotId && client.fingerprint === peer.peer_fingerprint
        )
      : []
  if (
    clients.length > 1 ||
    (clients.length === 1 && sender.peerHostId && sender.peerHostId !== clients[0].installationId)
  ) {
    return sender
  }
  return {
    ...sender,
    peerMail: true,
    ...(clients.length === 1 ? { peerHostId: clients[0].installationId } : {})
  }
}

function mailText(rows: MessageRow[]) {
  let text = ''
  const ranges = rows.map((row): OrchestrationMailContent => {
    if (text) {
      text += '\n\n'
    }
    const start = text.length
    const body = row.body.trim()
    const title = rows.length > 1 || !body ? row.subject.trim() : ''
    text += title
    const subjectEnd = text.length
    if (title && body) {
      text += '\n\n'
    }
    const bodyStart = text.length
    text += body
    if (rows.length > 1 && !title) {
      const firstLine = body.indexOf('\n')
      const end = firstLine === -1 ? text.length : start + firstLine
      return { subject: [start, end], body: [Math.min(end + 1, text.length), text.length] }
    }
    return { subject: [start, subjectEnd], body: [bodyStart, text.length] }
  })
  return { text, ranges }
}

function projectMessage(
  message: NativeChatMessage,
  host: TerminalMailHost,
  session: MailTranscript
): NativeChatMessage {
  if (
    message.role !== 'user' ||
    message.from ||
    message.blocks.length !== 1 ||
    message.blocks[0].type !== 'text'
  ) {
    return message
  }
  const notice = terminalMailNotice(message.blocks[0].text.trim())
  if (!notice || !matchesTerminal(host, session, notice.terminal)) {
    return message
  }
  const db = host.getExistingOrchestrationDb()
  if (!db) {
    return message
  }
  const rows = matchTerminalMail(
    db,
    notice,
    message.timestamp,
    (address) => host.orchestrationSenderNames.sender(address).name
  )
  if (!rows) {
    return message
  }
  const mailboxHandle = rows[0].to_handle
  const source = structuredMailSource({
    db,
    mailboxHandle,
    dispatchId: mailboxHandle.startsWith('dispatch:')
      ? mailboxHandle.slice('dispatch:'.length)
      : null,
    batch: rows,
    senderSnapshot: (party, reported, recorded) =>
      host.orchestrationSenderNames.snapshotOf(party, reported, recorded)
  })
  const { text, ranges } = mailText(rows)
  return {
    ...message,
    blocks: [{ type: 'text', text }],
    from: {
      ...source,
      senders: source.senders.map((sender) => identifyPeer(host, db, sender, rows)),
      orchestration: {
        ...source.orchestration,
        messages: source.orchestration.messages.map((entry, i) => ({
          ...entry,
          content: ranges[i]
        }))
      }
    }
  }
}

export function projectTerminalMail(
  messages: readonly NativeChatMessage[],
  host: TerminalMailHost,
  session: MailTranscript
): NativeChatMessage[] {
  return messages.map((message) => {
    try {
      return projectMessage(message, host, session)
    } catch {
      // A missing or unavailable mailbox must never hide the provider's transcript.
      return message
    }
  })
}

export function projectDesktopTerminalMail<T extends { messages: NativeChatMessage[] }>(
  frame: T,
  session: MailTranscript
): T {
  const host = desktopTerminalMailHost()
  return host ? { ...frame, messages: projectTerminalMail(frame.messages, host, session) } : frame
}
