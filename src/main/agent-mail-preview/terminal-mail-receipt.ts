import { getMessagesByIds } from '../runtime/orchestration/db/messages/messages-by-id'
import { ORCHESTRATION_DELIVERY_BATCH_LIMIT } from '../runtime/orchestration/db/messages/mailbox-routing-page'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { formatMessagePointer } from '../runtime/orchestration/mailbox/formatting/message-formatting'
import { terminalMailPointerIds, withTerminalMailPreview } from './terminal-mail-preview'

const NOTICE =
  /^You have (\d{1,2}) (?:new )?orchestration messages?(?: \(([^)]+)\))?(?: after delivery ([\w-]+),|\.)/
const COMMAND =
  /`(orca(?:-ide|-dev)?) orchestration check(?: --run ([\w-]+))? --terminal (term_[\w-]+)`/
const DELIVERY_WINDOW_SECONDS = 30

export function terminalMailNotice(text: string) {
  if (text.length > 4096 || !(text.startsWith('【') || text.startsWith('✉ 【'))) {
    return null
  }
  const start = text.lastIndexOf(' · You have ')
  if (start === -1) {
    return null
  }
  const notice = text.slice(start + 3)
  const header = NOTICE.exec(notice)
  const check = COMMAND.exec(notice)
  if (!header || !check) {
    return null
  }
  const [, cli, run, terminal] = check
  const count = Number(header[1])
  const ids = header[2]?.split(', ')
  if (
    (cli !== 'orca' && cli !== 'orca-dev' && cli !== 'orca-ide') ||
    count < 1 ||
    count > ORCHESTRATION_DELIVERY_BATCH_LIMIT ||
    (ids && (!terminalMailPointerIds(ids) || ids.length !== count || new Set(ids).size !== count))
  ) {
    return null
  }
  const mailbox = run ? `run:${run}` : terminal
  const pointer = formatMessagePointer(count, mailbox, cli, header[3], terminal, ids)
  if (pointer.trim() !== notice) {
    return null
  }
  return { text, pointer, mailbox, terminal, run, count, ids, legacy: text.startsWith('✉ ') }
}

type Notice = NonNullable<ReturnType<typeof terminalMailNotice>>

// A local terminal may have been renamed since delivery. Its id, mailbox and quoted body still match.
function withoutSenderLabels(text: string): string {
  return text.replace(/\u3010[^\u3010\u3011\r\n]{1,160}\u3011\u300c/gu, '【】「')
}

// Old transcripts have no message ids. Never match them on a truncated sender name alone.
function historicalIds(db: OrchestrationDb, mailbox: string, timestamp: number): string[] {
  const at = Math.floor(timestamp / 1000)
  const rows = db.db
    .prepare(
      `SELECT id FROM messages INDEXED BY idx_messages_undelivered_inbox WHERE to_handle IN (
         SELECT ?
         UNION ALL SELECT 'dispatch:' || id FROM dispatch_contexts WHERE assignee_handle = ?
         UNION ALL SELECT 'dispatch:' || dispatch_id FROM remote_dispatch_attachments WHERE terminal_handle = ?
       )
       AND read IN (0, 1) AND type <> 'heartbeat' AND delivery_contract = 'current_delivery'
       AND delivered_at BETWEEN datetime(?, 'unixepoch') AND datetime(?, 'unixepoch')
       ORDER BY sequence LIMIT ?`
    )
    .all(
      mailbox,
      mailbox,
      mailbox,
      at - DELIVERY_WINDOW_SECONDS,
      at + DELIVERY_WINDOW_SECONDS,
      ORCHESTRATION_DELIVERY_BATCH_LIMIT + 1
    )
  if (rows.length > ORCHESTRATION_DELIVERY_BATCH_LIMIT) {
    return []
  }
  return rows.flatMap((row) => (typeof row.id === 'string' ? [row.id] : []))
}

// A worker checks by terminal, but its mail remains addressed to the Dispatch.
function matchesMailbox(db: OrchestrationDb, requested: string, actual: string): boolean {
  if (requested === actual) {
    return true
  }
  if (!requested.startsWith('term_') || !actual.startsWith('dispatch:')) {
    return false
  }
  const id = actual.slice('dispatch:'.length)
  const owner = db.dispatches.getDispatchContextById(id)
  return (
    (owner
      ? owner.assignee_handle
      : db.remoteAttachments.getRemoteDispatchAttachment(id)?.terminal_handle) === requested
  )
}

export function matchTerminalMail(
  db: OrchestrationDb,
  notice: Notice,
  timestamp: number | null,
  resolve: (address: string) => string | null
): MessageRow[] | null {
  if (notice.run && !db.runs.getRunMailboxOwnerIdsForHandle(notice.terminal).includes(notice.run)) {
    return null
  }
  const ids = notice.ids ?? (timestamp ? historicalIds(db, notice.mailbox, timestamp) : [])
  if (ids.length < notice.count) {
    return null
  }
  const rows = getMessagesByIds(db, ids)
  let found: MessageRow[] | null = null
  const quoted = withoutSenderLabels(notice.text)
  for (let i = 0; i <= ids.length - notice.count; i++) {
    const batch = ids.slice(i, i + notice.count).flatMap((id) => rows.get(id) ?? [])
    if (
      batch.length !== notice.count ||
      !matchesMailbox(db, notice.mailbox, batch[0].to_handle) ||
      batch.some(
        (row) =>
          row.to_handle !== batch[0].to_handle ||
          (!row.delivered_at && !row.pointer_enter_pending) ||
          row.delivered_at !== batch[0].delivered_at
      )
    ) {
      continue
    }
    const rendered = withTerminalMailPreview(notice.pointer, batch, () => null, notice.legacy)
    if (withoutSenderLabels(rendered.trim()) !== quoted) {
      continue
    }
    // An extra same-second receipt could be in the unquoted tail of this batch.
    if (
      !notice.ids &&
      Array.from(rows.values()).filter(
        (row) => row.to_handle === batch[0].to_handle && row.delivered_at === batch[0].delivered_at
      ).length !== notice.count
    ) {
      return null
    }
    if (found) {
      return null
    }
    found = batch
  }
  // Renaming one of two identical senders cannot make the other a unique historical match.
  if (
    found &&
    notice.legacy &&
    withTerminalMailPreview(notice.pointer, found, resolve, true).trim() !== notice.text
  ) {
    return null
  }
  return found
}
