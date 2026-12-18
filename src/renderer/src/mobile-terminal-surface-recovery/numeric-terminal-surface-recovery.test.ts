import { describe, expect, it, vi } from 'vitest'
import { adoptLiveWorkspacePtySurfaces } from '../lib/workspace/activation/worktree-agent-live-surface-adoption'
import { runWorktreeAgentActivationGate } from '../lib/workspace/activation/worktree-agent-activation-gate'
import {
  LIVE_LEAF_ID,
  seedExistingSurface,
  testDeps,
  WORKTREE_ID
} from './activation-gate.test-fixture'
import type * as ResolveOwner from '@/lib/workspace/ownership/resolve-owner'

// Main places a local workspace's terminals itself; the window still places a paired server's.
vi.mock('@/lib/workspace/ownership/resolve-owner', async (importOriginal) => ({
  ...(await importOriginal<typeof ResolveOwner>()),
  runtimeEnvironmentIdUnlessTwin: () => 'paired-server'
}))

describe('numeric terminal surface recovery', () => {
  it('withholds a numeric fallback when the host cannot name its original pane', async () => {
    const { deps, createTab } = testDeps({
      sessions: [
        {
          id: '4',
          cwd: '/acp-workspace',
          worktreeId: WORKTREE_ID,
          title: 'Claude',
          agentOwnership: 'present'
        }
      ],
      surfaceOwners: new Map([['4', { unowned: true, recorded: null }]])
    })
    await expect(runWorktreeAgentActivationGate(WORKTREE_ID, deps)).resolves.toBe('blocked')
    expect(createTab).not.toHaveBeenCalled()
  })

  it('withholds a numeric fallback when another PTY occupies the recorded pane', async () => {
    const record = { ptyId: '4', tabId: 'original-4', paneKey: `original-4:${LIVE_LEAF_ID}` }
    const { deps, createTab } = testDeps({
      surfaceOwners: new Map([['4', { unowned: true, recorded: record }]])
    })
    seedExistingSurface(deps.getState(), {
      tabId: record.tabId,
      leafId: LIVE_LEAF_ID,
      boundPtyId: 'other-live-pty'
    })
    await expect(
      adoptLiveWorkspacePtySurfaces(deps.getState, WORKTREE_ID, ['4'], deps.listSurfaceOwners)
    ).resolves.toEqual({ surfaced: false, declinedPtyIds: ['4'] })
    expect(createTab).not.toHaveBeenCalled()
    expect(deps.getState().terminalLayoutsByTabId[record.tabId].ptyIdsByLeafId[LIVE_LEAF_ID]).toBe(
      'other-live-pty'
    )
  })
})
