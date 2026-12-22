import { readAnswerSenderSnapshot } from '../../shared/agent-session/journal/answer-sender-snapshot'
import {
  pairedLabelParts,
  senderAddressName
} from '../../shared/orchestration/mailbox/sender-address-name'
import { stripAnsiEscapeSequences } from '../../shared/terminal/protocol/escape/ansi-escape-sequences'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { isGeneratedId } from '../runtime/orchestration/db/generated-id'

type PreviewMessage = Pick<
  MessageRow,
  'from_handle' | 'answer_sender_snapshot' | 'subject' | 'body'
>

const MAX_PREVIEWS = 3

export function terminalMailPointerIds(ids: readonly string[]): readonly string[] | undefined {
  return ids.length <= MAX_PREVIEWS && ids.every((id) => isGeneratedId(id, 'msg')) ? ids : undefined
}

// The PTY sees keystrokes. Keep quoted fields on one line and shell syntax inert.
function previewText(value: string, limit: number): string {
  const text = stripAnsiEscapeSequences(value)
    .replace(/[\s\p{Cc}\p{Cs}\p{Bidi_Control}\u300c\u300d\u3010\u3011]+/gu, ' ')
    .trim()
  const chars = Array.from(text.slice(0, limit * 2 + 2))
  const clipped = chars.length > limit ? `${chars.slice(0, limit).join('')}…` : text
  return clipped.replace(/[!"#$%&'()*;<>?@[\\\]^`{|}~]/gu, (symbol) =>
    String.fromCharCode(symbol.charCodeAt(0) + 0xfee0)
  )
}

function senderLabel(
  message: PreviewMessage,
  resolve: (address: string) => string | null,
  legacy: boolean
): string {
  const address = message.from_handle
  const snapshot = readAnswerSenderSnapshot(message.answer_sender_snapshot)
  const saved = snapshot?.party.address === address ? snapshot : undefined
  const { own, suffix } = pairedLabelParts(address)
  const host = saved?.host || suffix.slice(' on '.length)
  const fallback = senderAddressName(own)?.replace(/^term_([a-f0-9]{8})-.+$/i, 'term_$1') || own
  let name = saved?.name
  if (!name && !host && (own.startsWith('term_') || own.startsWith('orca_session_id:'))) {
    try {
      name = resolve(address)
    } catch {
      // A closed terminal can lose its name while mail is waiting.
    }
  }
  const label = name && name !== address ? name : fallback
  return host
    ? `${previewText(label, legacy ? 10 : 40)} · ${previewText(host, legacy ? 10 : 24)}`
    : previewText(label, legacy ? 16 : 48)
}

export function withTerminalMailPreview(
  notice: string,
  messages: readonly PreviewMessage[],
  resolve: (address: string) => string | null,
  legacy = false
): string {
  try {
    const limit = messages.length === 1 ? 160 : 52
    const previews = messages.slice(0, MAX_PREVIEWS).map((message) => {
      const body = previewText(message.body, limit) || previewText(message.subject, limit)
      return `【${senderLabel(message, resolve, legacy)}】「${body}」`
    })
    const more = messages.length > MAX_PREVIEWS ? ` +${messages.length - MAX_PREVIEWS}` : ''
    return `\n${legacy ? '✉ ' : ''}${previews.join(' ')}${more} · ${notice.trimStart()}`
  } catch {
    // A malformed preview must never strand a reserved delivery.
    return notice
  }
}
