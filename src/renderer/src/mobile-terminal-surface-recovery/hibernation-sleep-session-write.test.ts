import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getHibernationPtyBindingFirstSeenAtByPaneKey,
  observeHibernationPtyBindings,
  resetHibernationPaneAgeForTests
} from '@/lib/agent-session/hibernation/agent-hibernation-pane-age'
import { DEFAULT_AGENT_HIBERNATION_IDLE_MS } from '@/lib/agent-session/hibernation/agent-hibernation-planner'
import { windowAcknowledgedSessionEntries } from '@/lib/workspace/persistence/workspace-session-acknowledged-entries'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { makeTab } from '@/store/terminals/testing/terminal-tab.test-fixture'
import { createTestStore, seedStore } from '@/store/testing/app-store-test-fixture'

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() }
}))
vi.mock('@/components/terminal-pane/pty-transport/delivery/pty-dispatcher', () => ({}))
vi.mock('@/components/terminal-pane/pty-transport/shutdown/pty-shutdown-data-suspension', () => ({
  restorePtyDataHandlersAfterFailedShutdown: vi.fn(),
  unregisterPtyDataHandlers: vi.fn(() => [])
}))

const WORKTREE = 'repo1::/path/wt1'
const TAB_ID = 'tab-1'
const LEAF_ID = '11111111-1111-4111-8111-111111111111'
const PANE_KEY = `${TAB_ID}:${LEAF_ID}`
const PTY_ID = `${WORKTREE}@@a1b2c3d4`

function seedDoneAgentStore() {
  const store = createTestStore()
  seedStore(store, {
    workspaceSessionReady: true,
    hydrationSucceeded: true,
    repos: [
      { id: 'repo1', path: '/path/wt1', displayName: 'repo1', badgeColor: '#000', addedAt: 1 }
    ],
    worktreesByRepo: {
      repo1: [makeWorktree({ id: WORKTREE, repoId: 'repo1', path: '/path/wt1' })]
    },
    tabsByWorktree: {
      [WORKTREE]: [makeTab({ id: TAB_ID, worktreeId: WORKTREE, title: 'Claude', ptyId: PTY_ID })]
    },
    terminalLayoutsByTabId: {
      [TAB_ID]: {
        root: { type: 'leaf', leafId: LEAF_ID },
        activeLeafId: LEAF_ID,
        expandedLeafId: null,
        ptyIdsByLeafId: { [LEAF_ID]: PTY_ID }
      }
    },
    ptyIdsByTabId: { [TAB_ID]: [PTY_ID] }
  })
  store
    .getState()
    .setAgentStatus(
      PANE_KEY,
      { state: 'done', prompt: 'finish task', agentType: 'claude', lastAssistantMessage: 'done' },
      'Claude',
      { updatedAt: 2_000, stateStartedAt: 1_000 },
      { tabId: TAB_ID, worktreeId: WORKTREE },
      { providerSession: { key: 'session_id', id: 'claude-session-1' } }
    )
  return store
}

describe('hibernation pane age reset', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetHibernationPaneAgeForTests()
    windowAcknowledgedSessionEntries.forget()
    vi.stubGlobal('window', {
      api: {
        pty: { kill: vi.fn().mockResolvedValue(undefined) },
        session: {
          patch: vi.fn().mockResolvedValue(undefined),
          patchEntries: vi.fn().mockResolvedValue({ status: 'applied' })
        }
      }
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('forgets the pane age on sleep and skips sleeping panes across 60s coordinator ticks', async () => {
    const store = seedDoneAgentStore()
    const initialSeenAt = 10_000
    observeHibernationPtyBindings({
      tabsByWorktree: store.getState().tabsByWorktree,
      terminalLayoutsByTabId: store.getState().terminalLayoutsByTabId,
      sleepingAgentSessionsByPaneKey: store.getState().sleepingAgentSessionsByPaneKey,
      now: initialSeenAt,
      idleMs: DEFAULT_AGENT_HIBERNATION_IDLE_MS
    })
    expect(getHibernationPtyBindingFirstSeenAtByPaneKey()[PANE_KEY]).toBe(initialSeenAt)

    await store.getState().shutdownCompletedAgentPaneForHibernation(WORKTREE, {
      paneKey: PANE_KEY,
      tabId: TAB_ID,
      leafId: LEAF_ID,
      ptyId: PTY_ID
    })

    expect(store.getState().sleepingAgentSessionsByPaneKey[PANE_KEY]?.origin).toBe('worktree-sleep')
    expect(getHibernationPtyBindingFirstSeenAtByPaneKey()[PANE_KEY]).toBeUndefined()

    // 60s ticks while still asleep must NOT re-insert the retained ptyIdsByLeafId binding.
    observeHibernationPtyBindings({
      tabsByWorktree: store.getState().tabsByWorktree,
      terminalLayoutsByTabId: store.getState().terminalLayoutsByTabId,
      sleepingAgentSessionsByPaneKey: store.getState().sleepingAgentSessionsByPaneKey,
      now: initialSeenAt + 60_000,
      idleMs: DEFAULT_AGENT_HIBERNATION_IDLE_MS
    })
    expect(getHibernationPtyBindingFirstSeenAtByPaneKey()[PANE_KEY]).toBeUndefined()

    // Once woken (sleeping record removed), the reused PTY id starts a fresh grace window.
    store.setState({ sleepingAgentSessionsByPaneKey: {} })
    const wakeSeenAt = initialSeenAt + DEFAULT_AGENT_HIBERNATION_IDLE_MS + 120_000
    observeHibernationPtyBindings({
      tabsByWorktree: store.getState().tabsByWorktree,
      terminalLayoutsByTabId: store.getState().terminalLayoutsByTabId,
      sleepingAgentSessionsByPaneKey: store.getState().sleepingAgentSessionsByPaneKey,
      now: wakeSeenAt,
      idleMs: DEFAULT_AGENT_HIBERNATION_IDLE_MS
    })
    expect(getHibernationPtyBindingFirstSeenAtByPaneKey()[PANE_KEY]).toBe(wakeSeenAt)
  })
})
