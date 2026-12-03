import { MENTION_MESSAGE_PREFIX, mentionSenderSnapshot } from './mention-sender'
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  mentionHistoryResultSchema,
  type MentionAction,
  type MentionMessage
} from '../../shared/workspace-session-mentions/contracts'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { replySubject } from '../../shared/orchestration/mailbox/reply-subject'
import { mentionPartySchema, partyBinding, type MentionParty } from './mention-parties'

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

export function mentionHistory(db: OrchestrationDb, party: MentionParty): MentionMessage[] {
  mailboxKey(db)
  const key = conversationKey(party)
  const messages = db.db
    .prepare(`
    SELECT m.id AS messageId, COALESCE(m.thread_id,m.id) AS threadId, m.body, m.reply_to AS replyTo,
      CASE WHEN w.source_id = ? THEN 'outgoing' ELSE 'incoming' END AS direction,
      json_extract(CASE WHEN w.source_id = ? THEN w.recipient ELSE w.sender END, '$.title') AS peerTitle,
      CASE WHEN w.source_id = ? THEN w.request_id END AS requestId, unixepoch(m.created_at)*1000 AS createdAt
    FROM workspace_mentions w JOIN messages m ON m.id = w.message_id
    WHERE w.source_id = ? OR w.target_id = ? ORDER BY m.sequence DESC LIMIT 200
  `)
    .all(key, key, key, key, key)
    .toReversed()
  return mentionHistoryResultSchema.parse({ messages }).messages
}

export function replyParties(
  db: OrchestrationDb,
  id: string
): { source: MentionParty; target: MentionParty; original: MessageRow } {
  mailboxKey(db)
  const row = db.db
    .prepare('SELECT sender,recipient FROM workspace_mentions WHERE message_id=?')
    .get(id)
  const original = db.getMessageById(id)
  if (!original || typeof row?.sender !== 'string' || typeof row.recipient !== 'string') {
    throw new Error('workspace_mention_unknown_message')
  }
  return {
    source: mentionPartySchema.parse(JSON.parse(row.recipient)),
    target: mentionPartySchema.parse(JSON.parse(row.sender)),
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
  const stored = db.getMessageById(prior.message_id)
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
  return db.commitMailboxMutation(() => {
    const prior = input.requestId && existingMention(db, source, input.requestId, input.actionHash)
    if (prior) {
      return { message: prior, inserted: false }
    }
    const id = MENTION_MESSAGE_PREFIX + randomUUID()
    const message = db.insertMessage({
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
      db.markAsRead([original.id], { kind: 'reply' })
    }
    input.onStored?.(message)
    return { message, inserted: true }
  })
}
