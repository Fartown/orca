import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createMentionHistoryPager } from '../../shared/workspace-session-mentions/history-pages'
import { bindMentionMailbox, canTakeWorkspaceMention } from './mention-delivery'
import { formatMessageBanner } from '../runtime/orchestration/mailbox/formatting/message-formatting'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import {
  existingMention,
  mentionHistory,
  readSignedMention,
  signMention,
  storeMention
} from './mention-mailbox'

const source = {
  worktreeId: '中文工作区/'.repeat(200),
  host: 'local',
  address: 'term_a',
  generation: 'pty-A:old',
  sessionId: 'session-a',
  paneKey: 'pane-a',
  title: '开发'
}
const target = {
  ...source,
  address: 'term_b',
  generation: 'pty-B:new',
  sessionId: 'session-b',
  paneKey: 'tab-b:2b933a05-ff21-4a10-93ba-17e17142e262',
  title: '测试'.repeat(200)
}

it('binds a saved selection to its source incarnation and commits a replayable mailbox record', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-mention-'))
  const path = join(dir, 'mail.sqlite')
  const db = new OrchestrationDb(path)
  const second = new OrchestrationDb(path)
  try {
    let occupyingSession = target.sessionId
    let replyCredentialAvailable = true
    let paneKey = target.paneKey
    let generation = target.generation
    bindMentionMailbox(second, {
      hasTerminalReplyCredential: () => replyCredentialAvailable,
      getTerminalHandleForPaneKey: (key) => (key === paneKey ? target.address : null),
      getOrchestrationDispatchAuthority: () => ({
        runtimeId: 'test',
        terminalHandle: target.address,
        worktreeId: target.worktreeId,
        ptyId: 'pty-B',
        paneKey,
        processIncarnation: generation,
        launchTokenHash: null,
        hostScope: { kind: 'local', hostId: 'local' }
      }),
      readAgentStatusOfPanes: () => [
        {
          paneKey,
          orcaSessionId: occupyingSession,
          connectionId: null,
          receivedAt: 1,
          stateStartedAt: 1,
          state: 'done',
          agentType: 'codex',
          prompt: '',
          worktreeId: target.worktreeId
        }
      ]
    })
    const ref = signMention(db, source, target)
    expect(ref).toHaveLength(86)
    expect(() =>
      readSignedMention(second, ref, source, [{ ...target, generation: 'replaced' }])
    ).toThrow('workspace_mention_recipient_changed')
    expect(readSignedMention(second, ref, source, [source, target])).toEqual([source, target])
    expect(() =>
      readSignedMention(second, ref, { ...source, generation: 'pty-A:replacement' }, [
        source,
        target
      ])
    ).toThrow('workspace_mention_source_changed')
    const send = { source, target, body: '检查重连', requestId: 'one-send', actionHash: 'hash-A' }
    expect(existingMention(second, source, send.requestId, send.actionHash)).toBeNull()
    const first = storeMention(db, send)
    expect(storeMention(second, send)).toEqual({ message: first.message, inserted: false })
    expect(() => storeMention(second, { ...send, actionHash: 'hash-B' })).toThrow(
      'workspace_mention_request_mismatch'
    )
    expect(formatMessageBanner(first.message)).toContain('From: 开发')
    expect(second.getUnreadMessages(target.address).map((row) => row.body)).toEqual(['检查重连'])
    paneKey = 'moved:2b933a05-ff21-4a10-93ba-17e17142e262'
    expect(second.getUnreadMessages(target.address).map((row) => row.id)).toEqual([
      first.message.id
    ])
    expect(() => readSignedMention(second, ref, source, [{ ...target, paneKey }])).toThrow(
      'workspace_mention_recipient_changed'
    )
    generation = 'pty-B:replacement'
    expect(canTakeWorkspaceMention(second, first.message.id)).toBe(false)
    generation = target.generation
    paneKey = 'moved:c8211b05-f0c7-4c73-835c-3e074ee03170'
    expect(canTakeWorkspaceMention(second, first.message.id)).toBe(false)
    paneKey = target.paneKey
    replyCredentialAvailable = false
    expect(second.getUnreadMessages(target.address)).toEqual([])
    replyCredentialAvailable = true
    occupyingSession = 'new-session-in-the-same-pty'
    expect(second.getUnreadMessages(target.address)).toEqual([])
    expect(second.getUndeliveredUnreadMessages(target.address)).toEqual([])
    expect(second.getAllMessagesForHandle(target.address)).toEqual([])
    expect(canTakeWorkspaceMention(second, first.message.id)).toBe(false)
    occupyingSession = target.sessionId
    expect(mentionHistory(second, target).messages).toHaveLength(1)
    expect(mentionHistory(second, { ...target, sessionId: 'replacement' }).messages).toEqual([])
    expect(second.getMessageById(first.message.id)?.read).toBe(0)
    storeMention(second, {
      source: target,
      target: source,
      original: first.message,
      body: '已通过',
      requestId: 'one-reply',
      actionHash: 'hash-C'
    })
    expect(
      mentionHistory(db, source).messages.map((row) => [
        row.direction,
        row.body,
        row.replyTo,
        row.threadId
      ])
    ).toEqual([
      ['outgoing', '检查重连', null, first.message.id],
      ['incoming', '已通过', first.message.id, first.message.id]
    ])
  } finally {
    second.close()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('round-trips ordered mailbox text across byte-limited history pages', async () => {
  const db = new OrchestrationDb(':memory:')
  try {
    const bodies = [
      '  中文  ',
      ...Array.from({ length: 5 }, (_, i) => i + '文'.repeat(32_767)),
      '回复🚀'.repeat(20_000)
    ]
    const ids = bodies.map(
      (body, index) =>
        storeMention(db, { source, target, body, requestId: String(index), actionHash: 'hash' })
          .message.id
    )
    const receipt = mentionHistory(db, source, undefined, '0', '  中文  ')
    expect(receipt.messages.some((m) => m.requestId === '0')).toBe(false)
    expect(receipt.storedBodyMatches).toBe(true)
    expect(mentionHistory(db, source, undefined, '0', '中文').storedBodyMatches).toBe(false)
    expect(mentionHistory(db, target, undefined, '0', bodies[0]).storedBodyMatches).toBeUndefined()
    const bytes: number[] = []
    const pager = createMentionHistoryPager(async (before) => {
      const page = mentionHistory(db, source, before)
      bytes.push(Buffer.byteLength(JSON.stringify(page)))
      return page
    })
    await pager.refresh()
    expect(pager.snapshot().messages.at(-1)?.messageId).toBe(ids.at(-1))
    expect(pager.snapshot().nextBefore).not.toBeNull()
    for (let i = 0; i < 10 && pager.snapshot().nextBefore; i++) {
      await pager.loadEarlier()
    }
    expect(pager.snapshot().nextBefore).toBeNull()
    expect(Math.max(...bytes)).toBeLessThanOrEqual(384 * 1024)
    expect(pager.snapshot().messages.map((row) => row.messageId)).toEqual(ids)
    expect(pager.snapshot().messages.map((row) => row.body)).toEqual(bodies)
  } finally {
    db.close()
  }
})
