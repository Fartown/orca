import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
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

it('binds a saved selection to its source incarnation and commits a replayable mailbox record', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-mention-'))
  const path = join(dir, 'mail.sqlite')
  const db = new OrchestrationDb(path)
  const second = new OrchestrationDb(path)
  try {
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
      paneKey: 'pane-b',
      title: '测试'.repeat(200)
    }
    let occupyingSession = target.sessionId
    bindMentionMailbox(second, {
      getTerminalHandleForPaneKey: () => target.address,
      getOrchestrationDispatchAuthority: () => ({
        runtimeId: 'test',
        terminalHandle: target.address,
        worktreeId: target.worktreeId,
        ptyId: 'pty-B',
        paneKey: target.paneKey,
        processIncarnation: target.generation,
        launchTokenHash: null,
        hostScope: { kind: 'local', hostId: 'local' }
      }),
      readAgentStatusOfPanes: () => [
        {
          paneKey: target.paneKey,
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
    occupyingSession = 'new-session-in-the-same-pty'
    expect(second.getUnreadMessages(target.address)).toEqual([])
    expect(second.getUndeliveredUnreadMessages(target.address)).toEqual([])
    expect(second.getAllMessagesForHandle(target.address)).toEqual([])
    expect(canTakeWorkspaceMention(second, first.message.id)).toBe(false)
    occupyingSession = target.sessionId
    expect(mentionHistory(second, target)).toHaveLength(1)
    expect(mentionHistory(second, { ...target, sessionId: 'replacement' })).toEqual([])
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
      mentionHistory(db, source).map((row) => [row.direction, row.body, row.replyTo, row.threadId])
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
