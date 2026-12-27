import {
  withDurableRuntimeStore,
  withRuntimePaneAdmission
} from '../../../../../main/runtime/construction/test-context/runtime-durable-store-fixture'
import { partialRuntimeStore } from '../../../../../main/runtime/construction/test-context/runtime-store-partial-fixture'
import type { RuntimeStore } from '../../../../../main/runtime/construction/runtime-store-contract'
import { afterEach, beforeEach, vi } from 'vitest'
import { announceSessionWrites } from '../../../../../main/runtime/terminal/layout/profile-session-store.test-fixture'
import type { OrcaRuntimeService } from '../../../../../main/runtime/orca-runtime'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { getDefaultWorkspaceSession } from '../../../../../shared/orca-profiles/constants'
import { applyCommandToSession } from '../../../../../main/persistence/terminal-topology/pane-admission/terminal-pane-admission'
import { resolveHostId } from '../../../../../main/persistence/loading-store/workspace-sessions/session-host-partitions'
import './runtime-test-module-registration.spec'
import {
  computeWorktreePathMock,
  ensurePathWithinWorkspaceMock
} from '../../orca-runtime-test-mocks/setup.spec'
import type { WorktreeMeta } from '../../../../../shared/worktree/meta-types'
import type { WorkspaceSessionState } from '../../../../../shared/workspace-session/workspace-session-state-types'
import type { Store } from '../../../../../main/persistence/loading-store/store'
import type { StoreParts } from '../../../../../main/persistence/loading-store/store-parts'
import type { HostWorktreeTarget } from '../../../../../shared/worktree/host-qualified-identity'

const TEST_REPO_ID = 'repo-1'
const TEST_WORKTREE_ID = `${TEST_REPO_ID}::/tmp/worktree-a`

async function syncSinglePty(
  runtime: OrcaRuntimeService,
  ptyId: string | null = 'pty-1',
  options: { tabTitle?: string | null; paneTitle?: string | null } = {}
): Promise<void> {
  runtime.attachWindow(1)
  await runtime.syncWindowGraph(1, {
    tabs: [
      {
        tabId: 'tab-1',
        worktreeId: TEST_WORKTREE_ID,
        title: options.tabTitle ?? 'Codex',
        activeLeafId: 'pane:1',
        layout: null
      }
    ],
    leaves: [
      {
        tabId: 'tab-1',
        worktreeId: TEST_WORKTREE_ID,
        leafId: 'pane:1',
        paneRuntimeId: 1,
        ptyId,
        paneTitle: options.paneTitle ?? null
      }
    ]
  })
}

const store = partialRuntimeStore({
  getRepo: (id: string) => store.getRepos().find((repo) => repo.id === id),
  getRepos: () => [
    {
      id: TEST_REPO_ID,
      path: '/tmp/repo',
      displayName: 'repo',
      badgeColor: 'blue',
      addedAt: 1
    }
  ],
  addRetiredWorktreeName: () => {},
  getRetiredWorktreeNameRegistry: () => ({ exhaustedTiers: 0, names: [] }),
  mergeRetiredWorktreeNames: () => false,
  addRepo: () => {},
  updateRepo: ({ id }: { id: string }, updates: Record<string, unknown>) =>
    ({
      ...store.getRepo(id),
      ...updates
    }) as never,
  getAllWorktreeMeta: (): Record<string, WorktreeMeta> => ({
    [TEST_WORKTREE_ID]: {
      displayName: 'foo',
      comment: '',
      linkedIssue: 123,
      linkedPR: null,
      linkedLinearIssue: null,
      linkedGitLabMR: null,
      linkedGitLabIssue: null,
      isArchived: false,
      isUnread: false,
      isPinned: false,
      sortOrder: 0,
      lastActivityAt: 0
    }
  }),
  getWorktreeMeta: (worktreeId: string) => store.getAllWorktreeMeta()[worktreeId],
  setWorktreeMeta: (_target: HostWorktreeTarget, meta: Record<string, unknown>) =>
    ({
      ...store.getAllWorktreeMeta()[TEST_WORKTREE_ID],
      ...meta
    }) as never,
  setWorktreeMetaBatch: vi.fn<Store['setWorktreeMetaBatch']>(),
  removeWorktreeMeta: () => {},
  getGitHubCache: () => undefined as never,
  getSettings: () => ({
    workspaceDir: '/tmp/workspaces',
    nestWorkspaces: false,
    refreshLocalBaseRefOnWorktreeCreate: false,
    branchPrefix: 'none',
    branchPrefixCustom: ''
  }),
  getProjects: () => []
})

function makeRuntimeStoreWithWorkspaceSession(
  initialSession: WorkspaceSessionState,
  // Session fixtures must answer only their host partition so hardcoded host ids fail.
  ownerHostId: ExecutionHostId = LOCAL_EXECUTION_HOST_ID
): { runtimeStore: RuntimeStore } {
  let session = initialSession
  const setSession = (next: WorkspaceSessionState): void => {
    session = next
  }
  const runtimeStore = withRuntimePaneAdmission(
    withDurableRuntimeStore({
      ...store,
      getWorkspaceSession: (hostId?: string) =>
        hostId === undefined || hostId === ownerHostId ? session : getDefaultWorkspaceSession(),
      getWorkspaceSessionHostIds: () => [ownerHostId],
      applyLayoutCommand: vi.fn<Store['applyLayoutCommand']>(async (command, hostIds, run = {}) => {
        const change = applyCommandToSession(
          resolveHostId(hostIds?.[0] ?? ownerHostId),
          session,
          command,
          undefined,
          run.live
        )
        if (
          change.value.ok &&
          change.effects?.stopPtyIds.length &&
          run.stopBeforeWrite?.(change.effects.stopPtyIds) === false
        ) {
          return { ok: false, code: 'pane_already_bound' } as const
        }
        session = change.session ?? session
        if (change.value.ok && change.effects) {
          run.onEffects?.(change.effects, change.value.result)
        }
        return change.value
      }),
      // Match durable headless-close persistence even in this in-memory store.
      flushOrThrow: vi.fn(),
      parts: {
        sessionSnapshots: { setWorkspaceSession: vi.fn(setSession) },
        ptyBindings: {
          persistPtyBinding: vi.fn<StoreParts['ptyBindings']['persistPtyBinding']>(
            async (input) => {
              const args = typeof input === 'function' ? input() : input
              if (!args) {
                return false
              }
              const tabs = session.tabsByWorktree[args.worktreeId] ?? []
              session = {
                ...session,
                tabsByWorktree: {
                  ...session.tabsByWorktree,
                  [args.worktreeId]: tabs.map((tab) =>
                    tab.id === args.tabId ? { ...tab, ptyId: args.ptyId } : tab
                  )
                },
                terminalLayoutsByTabId: {
                  ...session.terminalLayoutsByTabId,
                  [args.tabId]: {
                    ...(session.terminalLayoutsByTabId[args.tabId] ?? {
                      root: { type: 'leaf', leafId: args.leafId },
                      activeLeafId: args.leafId,
                      expandedLeafId: null
                    }),
                    ptyIdsByLeafId: {
                      ...session.terminalLayoutsByTabId[args.tabId]?.ptyIdsByLeafId,
                      [args.leafId]: args.ptyId
                    }
                  }
                }
              }
              return true
            }
          )
        }
      }
    })
  )
  return { runtimeStore }
}

// The runtime fixtures add session accessors to the shared store; drop them between tests.
const ownStoreKeys = new Set(Reflect.ownKeys(store))
beforeEach(() => {
  announceSessionWrites(store)
})
afterEach(() => {
  for (const key of Reflect.ownKeys(store)) {
    if (!ownStoreKeys.has(key)) {
      Reflect.deleteProperty(store, key)
    }
  }
})

computeWorktreePathMock.mockImplementation(
  (
    sanitizedName: string,
    repoPath: string,
    settings: { nestWorkspaces: boolean; workspaceDir: string }
  ) => {
    if (settings.nestWorkspaces) {
      const repoName =
        repoPath
          .split(/[\\/]/)
          .at(-1)
          ?.replace(/\.git$/, '') ?? 'repo'
      return `${settings.workspaceDir}/${repoName}/${sanitizedName}`
    }
    return `${settings.workspaceDir}/${sanitizedName}`
  }
)
ensurePathWithinWorkspaceMock.mockImplementation((targetPath: string) => targetPath)

export { TEST_WORKTREE_ID, makeRuntimeStoreWithWorkspaceSession, store, syncSinglePty }
