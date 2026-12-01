import { describe, expect, it } from 'vitest'
import {
  RendererStatusReplica,
  type RendererStatusMember
} from '../runtime/session-graph/renderer-status-replica'
import type { AgentStatusEntry } from '../../shared/agent-status/contracts/agent-status-types'

const baseRow: AgentStatusEntry = {
  paneKey: 'tab:leaf',
  state: 'done',
  agentType: 'claude',
  prompt: 'initial prompt',
  stateStartedAt: 100,
  updatedAt: 200,
  stateHistory: []
}

const member = (pty: string | null): RendererStatusMember => ({
  paneKey: 'tab:leaf',
  leafId: 'leaf',
  rendererPtyId: pty,
  worktreeId: 'workspace',
  statusSuppressionTitle: 'Claude'
})

const members = (pty: string | null) => new Map([['tab:leaf', member(pty)]])

const record = (pty: string | null, patch: Partial<AgentStatusEntry> = {}) => ({
  ...member(pty),
  row: { ...baseRow, ...patch }
})

function reconcile(replica: RendererStatusReplica, incoming: Map<string, RendererStatusMember>) {
  return replica.reconcileGraph(incoming, new Set(['workspace']))
}

describe('renderer status replica re-entry recovery', () => {
  it('unretires a transiently dropped occupant on re-entry and requests a snapshot without weakening the absence fence', () => {
    const replica = new RendererStatusReplica()
    replica.beginEpoch('renderer')
    reconcile(replica, members('pty-a'))
    replica.apply({
      type: 'snapshot',
      epoch: 'renderer',
      seq: 1,
      rows: [record('pty-a', { prompt: 'before-drop' })]
    })
    expect(replica.get('tab:leaf')?.row?.prompt).toBe('before-drop')
    expect(replica.needsSnapshot()).toBe(false)

    // Transient tab_missing drops the member and retires (tab:leaf, pty-a).
    reconcile(replica, new Map())
    expect(replica.get('tab:leaf')).toBeUndefined()
    expect(replica.needsSnapshot()).toBe(false)

    // A late in-flight change while absent stays fenced out.
    const lateWhileAbsent = replica.apply({
      type: 'changes',
      epoch: 'renderer',
      seq: 2,
      rows: [record('pty-a', { prompt: 'late-while-absent' })]
    })
    expect(lateWhileAbsent.accepted).toBe(true)
    expect(lateWhileAbsent.snapshotRequired).toBeUndefined()

    // The same tab/PTY returns to the graph without a renderer tombstone.
    reconcile(replica, members('pty-a'))
    expect(replica.get('tab:leaf')?.row).toBeUndefined()
    expect(replica.needsSnapshot()).toBe(true)

    // Subsequent live changes for the same occupant are accepted instead of blacklisted forever.
    const liveAfterReentry = replica.apply({
      type: 'changes',
      epoch: 'renderer',
      seq: 3,
      rows: [record('pty-a', { state: 'working', prompt: 'working-after-reentry' })]
    })
    expect(liveAfterReentry).toMatchObject({ accepted: true, snapshotRequired: true })
    expect(replica.get('tab:leaf')?.row).toMatchObject({
      state: 'working',
      prompt: 'working-after-reentry'
    })

    // Recovery snapshot clears the pending snapshot flag and restores unchanged idle rows too.
    const recovery = replica.apply({
      type: 'snapshot',
      epoch: 'renderer',
      seq: 4,
      rows: [record('pty-a', { state: 'done', prompt: 'restored-idle' })]
    })
    expect(recovery.accepted).toBe(true)
    expect(recovery.snapshotRequired).toBeUndefined()
    expect(replica.needsSnapshot()).toBe(false)
    expect([...recovery.worktrees]).toEqual(['workspace'])
    expect(replica.get('tab:leaf')?.row).toMatchObject({
      state: 'done',
      prompt: 'restored-idle'
    })
  })

  it('keeps prior PTY and unbound rows retired across an in-place PTY replacement', () => {
    const replica = new RendererStatusReplica()
    replica.beginEpoch('renderer')
    reconcile(replica, members('pty-a'))
    replica.apply({
      type: 'snapshot',
      epoch: 'renderer',
      seq: 1,
      rows: [record('pty-a', { prompt: 'from-a' }), record(null, { prompt: 'unbound-from-a' })]
    })

    reconcile(replica, members('pty-b'))
    expect(replica.needsSnapshot()).toBe(false)

    // Late unbound or pty-a updates must not attach to pty-b.
    const lateA = replica.apply({
      type: 'changes',
      epoch: 'renderer',
      seq: 2,
      rows: [record('pty-a', { prompt: 'stale-a' }), record(null, { prompt: 'stale-unbound' })]
    })
    expect(lateA.accepted).toBe(true)
    expect(lateA.snapshotRequired).toBeUndefined()
    expect(replica.get('tab:leaf')?.row).toBeUndefined()
  })
})
