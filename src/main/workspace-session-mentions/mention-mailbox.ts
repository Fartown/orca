import { MENTION_MESSAGE_PREFIX, mentionSenderSnapshot } from './mention-sender'
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  mentionMessageSchema,
  type MentionAction,
  type MentionHistoryCursor,
  type MentionHistoryPage,
  type MentionMessage
} from '../../shared/workspace-session-mentions/contracts'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { replySubject } from '../../shared/orchestration/mailbox/reply-subject'
import {
  mentionPartySchema,
  partyBinding,
  storedTerminalMentionParty,
  type MentionParty
} from './mention-parties'

const mailboxKeys = new WeakMap<OrchestrationDb, string>()
function mailboxKey(db: OrchestrationDb): string {
  const cached = mailboxKeys.get(db)
  if (cached) {
    return cached
  }
  db.db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_mention_keys (singleton INTEGER PRIMARY KEY CHECK(singleton=1), secret TEXT NOT NULL);
    INSERT OR IGNORE INTO workspace_mention_keys VALUES (1, hex(randomblob(32)));
    CREATE TABLE IF NOT EXISTS workspace_mentions (
      message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL, target_id TEXT NOT NULL,
      sender TEXT NOT NULL, recipient TEXT NOT NULL, request_id TEXT,
      action_hash TEXT NOT NULL, UNIQUE(source_id, request_id)
    );
    CREATE INDEX IF NOT EXISTS workspace_mentions_recipient ON workspace_mentions(target_id);
  `)
  const secret = db.db
    .prepare('SELECT secret FROM workspace_mention_keys WHERE singleton = 1')
    .get()?.secret
  if (typeof secret !== 'string') {
    throw new Error('workspace_mention_store_unavailable')
  }
  mailboxKeys.set(db, secret)
  return secret
}

function bindingSignature(db: OrchestrationDb, bindings: string[]): Buffer {
  return createHmac('sha256', mailboxKey(db)).update(JSON.stringify(bindings)).digest()
}

export function signMention(
  db: OrchestrationDb,
  source: MentionParty,
  target: MentionParty
): string {
  const sender = partyBinding(source)
  return Buffer.concat([
    bindingSignature(db, [sender]),
    bindingSignature(db, [sender, partyBinding(target)])
  ]).toString('base64url')
}

export function readSignedMention(
  db: OrchestrationDb,
  token: string,
  current: MentionParty,
  candidates: readonly MentionParty[]
): [MentionParty, MentionParty] {
  const signed = Buffer.from(token, 'base64url')
  if (signed.length !== 64 || signed.toString('base64url') !== token) {
    throw new Error('workspace_mention_recipient_changed')
  }
  const sender = partyBinding(current)
  if (!timingSafeEqual(signed.subarray(0, 32), bindingSignature(db, [sender]))) {
    throw new Error('workspace_mention_source_changed')
  }
  const parties = candidates.filter(
    (party) => party.host === current.host && party.worktreeId === current.worktreeId
  )
  const target = parties.find((party) =>
    timingSafeEqual(signed.subarray(32), bindingSignature(db, [sender, partyBinding(party)]))
  )
  if (!target) {
    throw new Error('workspace_mention_recipient_changed')
  }
  return [parties.find((party) => partyBinding(party) === sender) ?? current, target]
}

function conversationKey(party: MentionParty): string {
  return JSON.stringify([party.worktreeId, party.host, party.sessionId])
}

// Smaller than one mobile bridge frame including its envelope. JSON escaping and UTF-8 both count.
const HISTORY_PAGE_BYTES = 384 * 1024
const HISTORY_PAGE_ROWS = 100

export function mentionHistory(
  db: OrchestrationDb,
  party: MentionParty,
  before?: MentionHistoryCursor,
  requestId?: string,
  expectedBody?: string
): MentionHistoryPage {
  mailboxKey(db)
  const key = conversationKey(party)
  const stored = requestId
    ? db.db
        .prepare(`
        SELECT m.body = ? AS matches FROM workspace_mentions w JOIN messages m ON m.id=w.message_id
        WHERE w.source_id = ? AND w.request_id = ?
      `)
        .get(expectedBody ?? null, key, requestId)
    : undefined
  const receipt = {
    storedRequestId: stored && requestId ? requestId : null,
    ...(stored && expectedBody !== undefined && { storedBodyMatches: stored.matches === 1 })
  }
  const messages: MentionMessage[] = []
  let nextBefore: MentionHistoryCursor | null = null
  // Reserve space for both bounded cursor integers, the receipt and punctuation outside the array.
  let bytes = Buffer.byteLength(
    JSON.stringify({
      messages,
      nextBefore: { sequence: Number.MAX_SAFE_INTEGER, bodyEnd: Number.MAX_SAFE_INTEGER },
      ...receipt
    })
  )
  const rows = db.db
    .prepare(`
    SELECT m.sequence, m.id AS messageId, COALESCE(m.thread_id,m.id) AS threadId, m.body, m.reply_to AS replyTo,
      CASE WHEN w.source_id = ? THEN 'outgoing' ELSE 'incoming' END AS direction,
      substr(json_extract(CASE WHEN w.source_id = ? THEN w.recipient ELSE w.sender END, '$.title'),1,4096) AS peerTitle,
      CASE WHEN w.source_id = ? THEN w.request_id END AS requestId, unixepoch(m.created_at)*1000 AS createdAt
    FROM messages m JOIN workspace_mentions w ON m.id = w.message_id
    WHERE (w.source_id = ? OR w.target_id = ?) AND m.sequence ${before?.bodyEnd ? '<=' : '<'} ?
    ORDER BY m.sequence DESC LIMIT ?
  `)
    .iterate(
      key,
      key,
      key,
      key,
      key,
      before?.sequence ?? Number.MAX_SAFE_INTEGER,
      HISTORY_PAGE_ROWS + 1
    )
  let oldest = 0
  for (const raw of rows) {
    const { sequence, ...fields } = raw
    const row = mentionMessageSchema.parse(fields)
    // A CLI agent can reply with more than one composer's worth of text. Page it losslessly.
    const end =
      before && before.sequence === sequence && before.bodyEnd
        ? Math.min(before.bodyEnd, row.body.length)
        : row.body.length
    let start = Math.max(0, end - 32_768)
    if (start && row.body.charCodeAt(start) >= 0xdc00 && row.body.charCodeAt(start) <= 0xdfff) {
      start--
    }
    row.body = row.body.slice(start, end)
    if (start) {
      row.bodyStart = start
    }
    const size = Buffer.byteLength(JSON.stringify(row)) + 1
    if (
      messages.length &&
      (bytes + size > HISTORY_PAGE_BYTES || messages.length === HISTORY_PAGE_ROWS)
    ) {
      nextBefore = { sequence: oldest }
      break
    }
    messages.push(row)
    bytes += size
    oldest = Number(sequence)
    if (start) {
      nextBefore = { sequence: oldest, bodyEnd: start }
      break
    }
  }
  return { messages: messages.toReversed(), nextBefore, ...receipt }
}

export function replyParties(
  runtime: Parameters<typeof storedTerminalMentionParty>[0],
  db: OrchestrationDb,
  id: string
): { source: MentionParty; target: MentionParty; original: MessageRow } {
  mailboxKey(db)
  const row = db.db
    .prepare('SELECT sender,recipient FROM workspace_mentions WHERE message_id=?')
    .get(id)
  const original = db.inbox.getMessageById(id)
  if (!original || typeof row?.sender !== 'string' || typeof row.recipient !== 'string') {
    throw new Error('workspace_mention_unknown_message')
  }
  const resolve = (json: string, mismatch: string): MentionParty => {
    const saved = mentionPartySchema.parse(JSON.parse(json))
    if (saved.generation === null) {
      return saved
    }
    const current = storedTerminalMentionParty(runtime, saved)
    if (!current) {
      throw new Error(mismatch)
    }
    return { ...saved, paneKey: current.paneKey }
  }
  return {
    source: resolve(row.recipient, 'workspace_mention_source_changed'),
    target: resolve(row.sender, 'workspace_mention_recipient_changed'),
    original
  }
}

export function mentionActionHash(action: MentionAction): string {
  return createHash('sha256').update(JSON.stringify(action)).digest('hex')
}

export function existingMention(
  db: OrchestrationDb,
  source: MentionParty,
  requestId: string,
  actionHash: string
): MessageRow | null {
  mailboxKey(db)
  const prior = db.db
    .prepare(
      'SELECT message_id, action_hash FROM workspace_mentions WHERE source_id=? AND request_id=?'
    )
    .get(conversationKey(source), requestId)
  if (!prior) {
    return null
  }
  if (prior.action_hash !== actionHash || typeof prior.message_id !== 'string') {
    throw new Error('workspace_mention_request_mismatch')
  }
  const stored = db.inbox.getMessageById(prior.message_id)
  if (!stored) {
    throw new Error('workspace_mention_store_unavailable')
  }
  return stored
}

export function storeMention(
  db: OrchestrationDb,
  input: {
    source: MentionParty
    target: MentionParty
    body: string
    original?: MessageRow
    requestId: string | null
    actionHash: string
    onStored?: (row: MessageRow) => void
  }
): { message: MessageRow; inserted: boolean } {
  mailboxKey(db)
  const { source, target, original } = input
  if (
    source.host !== target.host ||
    source.worktreeId !== target.worktreeId ||
    source.sessionId === target.sessionId
  ) {
    throw new Error('workspace_mention_recipient_changed')
  }
  return db.messages.commitMessageMutation(() => {
    const prior = input.requestId && existingMention(db, source, input.requestId, input.actionHash)
    if (prior) {
      return { message: prior, inserted: false }
    }
    const id = MENTION_MESSAGE_PREFIX + randomUUID()
    const message = db.messages.insertMessage({
      id,
      from: source.address,
      to: target.address,
      senderPaneKey: source.paneKey,
      answerSenderSnapshot: mentionSenderSnapshot(source),
      body: input.body,
      subject: original ? replySubject(original.subject) : source.title,
      threadId: original?.thread_id ?? original?.id ?? id,
      replyTo: original?.id
    })
    db.db
      .prepare(
        'INSERT INTO workspace_mentions(message_id,source_id,target_id,sender,recipient,request_id,action_hash) VALUES(?,?,?,?,?,?,?)'
      )
      .run(
        id,
        conversationKey(source),
        conversationKey(target),
        JSON.stringify(mentionPartySchema.parse(source)),
        JSON.stringify(mentionPartySchema.parse(target)),
        input.requestId,
        input.actionHash
      )
    if (original) {
      db.inbox.markAsRead([original.id], { kind: 'reply' })
    }
    input.onStored?.(message)
    return { message, inserted: true }
  })
}
