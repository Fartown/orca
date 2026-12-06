import { describe, expect, it } from 'vitest'
import { resolveEnvironmentFromStore } from '../remote-runtime/host-store/runtime-environment-selection'
import { projectHostSetupProjectionFromRepos } from '../project/host-setup/project-host-setup-projection'
import type { Repo } from '../repository/repo-types'
import { fetchPairedServerCatalog } from '../sidebar-list/catalog/paired-server-catalog'
import type {
  RuntimeWorktreeAgentRow,
  RuntimeWorktreePsSummary
} from '../worktree/catalog/runtime-worktree-contracts'
import { formatUnsavedRemoteHostId, selectSafePairedServerArg } from './paired-server-selector'
import { resolveCrossHostProjectEquivalence } from './project-equivalence'
import { buildProjectSessionsResult } from './session-routing'
import type { CallerIdentityContext, HostCatalogSnapshot } from './types'

function makeAgent(
  overrides: Partial<RuntimeWorktreeAgentRow> & Pick<RuntimeWorktreeAgentRow, 'paneKey' | 'state'>
): RuntimeWorktreeAgentRow {
  return {
    parentPaneKey: null,
    agentType: 'claude',
    prompt: 'Implement feature',
    taskTitle: null,
    displayName: null,
    lastAssistantMessage: 'Working on tests',
    toolName: null,
    toolInput: null,
    interrupted: false,
    stateStartedAt: 1000,
    updatedAt: 2000,
    ...overrides
  }
}

function makeWorktree(
  overrides: Partial<RuntimeWorktreePsSummary> &
    Pick<RuntimeWorktreePsSummary, 'worktreeId' | 'repoId' | 'path' | 'repo'>
): RuntimeWorktreePsSummary {
  return {
    branch: 'main',
    isArchived: false,
    isMainWorktree: true,
    hasHostSidebarActivity: true,
    parentWorktreeId: null,
    childWorktreeIds: [],
    displayName: overrides.repo,
    workspaceStatus: 'active',
    sortOrder: 0,
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    linkedGitLabMR: null,
    linkedGitLabIssue: null,
    comment: '',
    isPinned: false,
    isActive: true,
    unread: false,
    liveTerminalCount: 1,
    hasAttachedPty: true,
    lastOutputAt: 2000,
    preview: '',
    status: 'active',
    agents: [],
    ...overrides
  }
}

function makeRepo(overrides: Partial<Repo> & Pick<Repo, 'id' | 'path' | 'displayName'>): Repo {
  return {
    badgeColor: '#3b82f6',
    addedAt: 1000,
    ...overrides
  }
}

describe('paired-server-selector & host key fingerprint', () => {
  it('falls back to environmentId for name==other.id, --leading-dash, reserved local, and case-insensitive duplicates', () => {
    const envs = [
      { id: 'env-a', name: 'dbox-1' },
      { id: 'env-b', name: 'env-a' },
      { id: 'env-c', name: '--blue' },
      { id: 'env-d', name: 'Local' },
      { id: 'env-e', name: 'Alpha' },
      { id: 'env-f', name: 'alpha' }
    ]

    expect(selectSafePairedServerArg(envs, envs[0]!)).toBe('dbox-1')
    expect(selectSafePairedServerArg(envs, envs[1]!)).toBe('env-b')
    expect(selectSafePairedServerArg(envs, envs[2]!)).toBe('env-c')
    expect(selectSafePairedServerArg(envs, envs[3]!)).toBe('env-d')
    expect(selectSafePairedServerArg(envs, envs[4]!)).toBe('env-e')
    expect(selectSafePairedServerArg(envs, envs[5]!)).toBe('env-f')

    for (const env of envs) {
      const selected = selectSafePairedServerArg(envs, env)
      expect(resolveEnvironmentFromStore({ environments: envs }, selected).id).toBe(env.id)
    }
  })

  it('hashes decoded public key bytes so padded standard and unpadded URL-safe Base64 produce identical hostIds', () => {
    const rawKey = Uint8Array.from(Array.from({ length: 32 }, (_, i) => (i * 17 + 251) & 0xff))
    const standardPadded = Buffer.from(rawKey).toString('base64')
    const urlSafeUnpadded = standardPadded
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
    const differentKey = Uint8Array.from(rawKey)
    differentKey[0] = (differentKey[0]! + 1) & 0xff
    const differentB64 = Buffer.from(differentKey).toString('base64')

    expect(standardPadded).not.toBe(urlSafeUnpadded)
    expect(formatUnsavedRemoteHostId(standardPadded)).toBe(
      formatUnsavedRemoteHostId(urlSafeUnpadded)
    )
    expect(formatUnsavedRemoteHostId(standardPadded)).toMatch(/^remote:key:[0-9a-f]{16}$/)
    expect(formatUnsavedRemoteHostId(standardPadded)).not.toBe(
      formatUnsavedRemoteHostId(differentB64)
    )
  })
})

describe('buildProjectSessionsResult', () => {
  const gitRemote = {
    provider: 'github' as const,
    host: 'github.com',
    owner: 'org',
    repo: 'orca',
    canonicalKey: 'github.com/org/orca',
    remoteName: 'origin',
    remoteUrl: 'https://github.com/org/orca.git'
  }

  it('preserves independent rows with parentPaneKey, ranks by AGENT_STATUS_STATES, isolates isSelf by original partition, and never infers exited from omitted hasLivePty', () => {
    const localSnap: HostCatalogSnapshot = {
      endpointHostId: 'local',
      hostLabel: 'Mac-Mini',
      environmentId: null,
      environmentName: null,
      repos: [
        makeRepo({
          id: 'r1',
          path: '/Users/alice/orca',
          displayName: 'orca',
          gitRemoteIdentity: gitRemote
        })
      ],
      projects: [],
      setups: [],
      projectGroups: [],
      worktrees: [
        makeWorktree({
          worktreeId: 'wt-1',
          repoId: 'r1',
          path: '/Users/alice/orca',
          repo: 'orca',
          unverifiableTerminalCount: 1,
          agents: [
            makeAgent({
              paneKey: 'pane-main',
              address: 'term_same',
              state: 'waiting',
              hasLivePty: true,
              updatedAt: 3000,
              children: [
                {
                  id: 'child-1',
                  kind: 'agent',
                  state: 'working',
                  membership: 'live',
                  firstObservedAt: 1000,
                  observedAt: 3000,
                  stoppable: false,
                  invocation: { invocationId: 'child-1', generation: 0 }
                }
              ],
              subagents: [{ id: 'sub-1', state: 'working', startedAt: 1000 }]
            }),
            makeAgent({
              paneKey: 'pane-worker',
              parentPaneKey: 'pane-main',
              address: 'term_child_independent',
              state: 'working',
              updatedAt: 2500
            })
          ]
        })
      ],
      truncated: false
    }

    const dboxSnap: HostCatalogSnapshot = {
      endpointHostId: 'runtime:env-dbox',
      hostLabel: 'Dbox',
      environmentId: 'env-dbox',
      environmentName: 'Dbox',
      repos: [
        makeRepo({
          id: 'r2',
          path: '/home/dev/orca',
          displayName: 'orca',
          gitRemoteIdentity: gitRemote
        })
      ],
      projects: [],
      setups: [],
      projectGroups: [],
      worktrees: [
        makeWorktree({
          worktreeId: 'wt-2',
          repoId: 'r2',
          path: '/home/dev/orca',
          repo: 'orca',
          agents: [
            makeAgent({
              paneKey: 'pane-remote',
              address: 'term_same',
              state: 'blocked',
              structuredHostOwned: true,
              updatedAt: 4000
            }),
            makeAgent({
              paneKey: 'pane-done',
              address: 'orca_session_id:sess-done',
              orcaSessionId: 'sess-done',
              state: 'done',
              updatedAt: 1000
            })
          ]
        })
      ],
      truncated: false
    }

    const caller: CallerIdentityContext = {
      cwd: '/Users/alice/orca',
      isRemote: false,
      callerExecutionHostId: 'local',
      callerWorkspaceIds: [],
      localEnvironmentExplicit: true,
      terminalHandle: 'term_same'
    }
    const selection = resolveCrossHostProjectEquivalence({
      snapshots: [localSnap, dboxSnap],
      sshTargets: [],
      pairedEnvironments: [{ id: 'env-dbox', name: 'Dbox' }],
      caller,
      mergeMode: 'default'
    })

    const result = buildProjectSessionsResult({
      selection,
      caller,
      options: { mergeMode: 'default', activeOnly: false, minimal: false },
      pairedEnvironments: [{ id: 'env-dbox', name: 'Dbox' }],
      sshTargets: [],
      unreachableHosts: [],
      truncatedEndpointIds: new Set(),
      commandShell: 'posix',
      fetchedAt: 5000
    })

    expect(result.sessions.map((s) => s.state)).toEqual(['working', 'blocked', 'waiting', 'done'])

    const independentChild = result.sessions.find((s) => s.address === 'term_child_independent')
    expect(independentChild?.parentPaneKey).toBe('pane-main')
    expect(independentChild?.livenessEvidence).toBe('unverifiable')
    expect(independentChild?.reachableForMail).toBe(true)

    const localSelf = result.sessions.find((s) => s.hostId === 'local' && s.address === 'term_same')
    const remoteSameHandle = result.sessions.find(
      (s) => s.hostId === 'runtime:env-dbox' && s.address === 'term_same'
    )
    expect(localSelf?.isSelf).toBe(true)
    expect(localSelf?.mailRoute).toEqual({ kind: 'local', to: 'term_same', environment: 'local' })
    expect(localSelf?.readRoute?.environment).toBe('local')
    expect(remoteSameHandle?.isSelf).toBe(false)
    expect(remoteSameHandle?.readRoute?.environment).toBe('Dbox')
    expect(result.hosts[0]?.worktrees).toEqual([{ worktreeId: 'wt-1', path: '/Users/alice/orca' }])

    const minimalRes = buildProjectSessionsResult({
      selection,
      caller,
      options: { mergeMode: 'default', activeOnly: true, minimal: true },
      pairedEnvironments: [{ id: 'env-dbox', name: 'Dbox' }],
      sshTargets: [],
      unreachableHosts: [],
      truncatedEndpointIds: new Set(),
      commandShell: 'posix',
      fetchedAt: 5000
    })
    expect(minimalRes.sessions.every((s) => s.state !== 'done')).toBe(true)
    expect(
      minimalRes.sessions.every(
        (s) => s.prompt === null && s.lastAssistantMessage === null && s.readRoute === null
      )
    ).toBe(true)
  })

  it.each([false, true])(
    'groups separate paired execution surfaces with a second SSH checkout=%s',
    async (hasSecondSshCheckout) => {
      const mini = makeRepo({
        id: 'mini',
        path: '/dev/orca',
        displayName: 'Orca',
        gitRemoteIdentity: gitRemote
      })
      const downstream = makeRepo({
        id: 'downstream',
        path: '/home/dev/orca',
        displayName: 'Orca',
        gitRemoteIdentity: gitRemote,
        connectionId: 'build-box',
        executionHostId: 'ssh:build-box'
      })
      const repos = [
        makeRepo({
          id: 'dbox',
          path: '/srv/orca',
          displayName: 'Orca',
          gitRemoteIdentity: gitRemote
        }),
        downstream
      ]
      if (hasSecondSshCheckout) {
        repos.push({ ...downstream, id: 'downstream-copy', path: '/home/dev/orca-copy' })
      }
      const { projects, setups } = projectHostSetupProjectionFromRepos(repos)
      const replies = new Map<string, unknown>([
        ['repo.list', { repos }],
        ['projectGroup.list', { groups: [] }],
        ['project.list', { projects }],
        ['projectHostSetup.list', { setups }]
      ])
      const catalog = await fetchPairedServerCatalog(
        'env-dbox',
        async (method) => ({
          id: 'reply',
          ok: true,
          result: replies.get(method),
          _meta: { runtimeId: 'dbox' }
        }),
        null
      )
      const caller: CallerIdentityContext = {
        cwd: mini.path,
        isRemote: false,
        callerExecutionHostId: 'local',
        callerWorkspaceIds: []
      }
      const pairedEnvironments = [{ id: 'env-dbox', name: 'Dbox' }]
      const selection = resolveCrossHostProjectEquivalence({
        snapshots: [
          {
            endpointHostId: 'local',
            hostLabel: 'Mini',
            environmentId: null,
            environmentName: null,
            repos: [mini],
            projects: [],
            setups: [],
            projectGroups: [],
            worktrees: [],
            truncated: false
          },
          {
            endpointHostId: 'runtime:env-dbox',
            hostLabel: 'Dbox',
            environmentId: 'env-dbox',
            environmentName: 'Dbox',
            repos: catalog!.repos,
            projects: [...catalog!.projection.projects],
            setups: [...catalog!.projection.setups],
            projectGroups: catalog!.projectGroups,
            truncated: false,
            worktrees: repos.map((repo) =>
              makeWorktree({
                worktreeId: `wt-${repo.id}`,
                repoId: repo.id,
                ...(repo.executionHostId ? { hostId: repo.executionHostId } : {}),
                path: repo.path,
                repo: repo.displayName,
                agents: [makeAgent({ paneKey: 'p1', address: `term_${repo.id}`, state: 'working' })]
              })
            )
          }
        ],
        sshTargets: [],
        pairedEnvironments,
        caller,
        mergeMode: 'default'
      })
      const result = buildProjectSessionsResult({
        selection,
        caller,
        options: { mergeMode: 'default', activeOnly: false, minimal: false },
        pairedEnvironments,
        sshTargets: [],
        unreachableHosts: [],
        truncatedEndpointIds: new Set(),
        commandShell: 'posix',
        fetchedAt: 3000
      })
      expect(selection.matchedWorktrees.map(({ entry }) => entry.rawHostId)).toEqual(
        hasSecondSshCheckout
          ? ['runtime:env-dbox']
          : ['runtime:env-dbox', 'nested:env-dbox/build-box']
      )
      const route = { kind: 'paired_server', on: 'Dbox', environmentId: 'env-dbox' }
      expect(result.sessions.map((session) => session.mailRoute)).toEqual(
        hasSecondSshCheckout
          ? [{ ...route, to: 'term_dbox' }]
          : [
              { ...route, to: 'term_dbox' },
              { ...route, to: 'term_downstream' }
            ]
      )
    }
  )

  it('never leaks pairing codes and marks unsaved remote routes as non-executable', () => {
    const unsavedSnap: HostCatalogSnapshot = {
      endpointHostId: formatUnsavedRemoteHostId(Buffer.alloc(32, 7).toString('base64')),
      hostLabel: 'Ephemeral-Box',
      environmentId: null,
      environmentName: null,
      unsavedRemote: true,
      repos: [
        makeRepo({ id: 'r1', path: '/srv/orca', displayName: 'orca', gitRemoteIdentity: gitRemote })
      ],
      projects: [],
      setups: [],
      projectGroups: [],
      worktrees: [
        makeWorktree({
          worktreeId: 'wt-1',
          repoId: 'r1',
          path: '/srv/orca',
          repo: 'orca',
          agents: [makeAgent({ paneKey: 'p1', address: 'term_1', state: 'working' })]
        })
      ],
      truncated: false
    }

    const caller: CallerIdentityContext = {
      cwd: '/tmp',
      isRemote: true,
      callerExecutionHostId: 'local',
      callerWorkspaceIds: []
    }
    const selection = resolveCrossHostProjectEquivalence({
      snapshots: [unsavedSnap],
      sshTargets: [],
      pairedEnvironments: [],
      caller,
      projectSelector: 'orca',
      mergeMode: 'default'
    })
    const res = buildProjectSessionsResult({
      selection,
      caller,
      options: { mergeMode: 'default', activeOnly: false, minimal: false },
      pairedEnvironments: [],
      sshTargets: [],
      unreachableHosts: [],
      truncatedEndpointIds: new Set(),
      commandShell: 'posix',
      fetchedAt: 1000
    })

    const session = res.sessions[0]!
    expect(session.hostId).toMatch(/^remote:key:[0-9a-f]{16}$/)
    expect(session.reachableForMail).toBe(false)
    expect(session.unreachableReason).toBe('unsaved_remote_environment')
    expect(session.mailRoute).toEqual({
      kind: 'unsaved_remote',
      to: 'term_1',
      executableHere: false
    })
    expect(session.mailCommand).toBeNull()
    expect(session.readCommand).toBeNull()
  })

  it('moves self to the matching checkout only after confirming the original SSH session', () => {
    const caller: CallerIdentityContext = {
      cwd: '/srv/orca',
      isRemote: false,
      callerExecutionHostId: 'ssh:target',
      callerWorkspaceIds: [],
      terminalHandle: 'term_self',
      paneKey: 'pane_self'
    }
    const pairedEnvironments = [
      { id: 'env', name: 'Dbox', orcadDeployment: { kind: 'ssh' as const, sshTargetId: 'target' } }
    ]
    const sshTargets = [{ id: 'target', name: 'Dbox', connected: true }]
    const original = makeWorktree({
      worktreeId: 'ssh-wt',
      repoId: 'ssh-repo',
      hostId: 'ssh:target',
      path: '/srv/orca',
      repo: 'orca'
    })
    const self = makeAgent({ paneKey: 'pane_self', address: 'term_self', state: 'working' })
    const sshSnapshot: HostCatalogSnapshot = {
      endpointHostId: 'local',
      hostLabel: 'Desktop',
      environmentId: null,
      environmentName: null,
      repos: [
        makeRepo({
          id: 'ssh-repo',
          path: '/srv/orca',
          displayName: 'orca',
          connectionId: 'target',
          gitRemoteIdentity: gitRemote
        })
      ],
      projects: [],
      setups: [],
      projectGroups: [],
      worktrees: [original],
      truncated: false
    }
    const pairedSnapshot: HostCatalogSnapshot = {
      ...sshSnapshot,
      endpointHostId: 'runtime:env',
      environmentId: 'env',
      environmentName: 'Dbox',
      repos: [
        makeRepo({
          id: 'remote-repo',
          path: '/srv/orca',
          displayName: 'orca',
          gitRemoteIdentity: gitRemote
        })
      ],
      worktrees: [
        makeWorktree({
          worktreeId: 'copy',
          repoId: 'remote-repo',
          path: '/srv/orca',
          repo: 'orca',
          agents: [{ ...self }]
        }),
        makeWorktree({
          worktreeId: 'sibling',
          repoId: 'remote-repo',
          path: '/srv/sibling',
          repo: 'orca',
          agents: [{ ...self, address: 'term_other' }]
        }),
        makeWorktree({ worktreeId: 'idle', repoId: 'remote-repo', path: '/srv/idle', repo: 'orca' })
      ]
    }
    const result = (ssh: HostCatalogSnapshot, paired: HostCatalogSnapshot) =>
      buildProjectSessionsResult({
        selection: resolveCrossHostProjectEquivalence({
          snapshots: [ssh, paired],
          sshTargets,
          pairedEnvironments,
          caller,
          mergeMode: 'default'
        }),
        caller,
        options: { mergeMode: 'default', activeOnly: false, minimal: false },
        pairedEnvironments,
        sshTargets,
        unreachableHosts: [],
        truncatedEndpointIds: new Set(paired.truncated ? [paired.endpointHostId] : []),
        commandShell: 'posix',
        fetchedAt: 1000
      })
    expect(result(sshSnapshot, pairedSnapshot).sessions.map((session) => session.isSelf)).toEqual([
      false,
      false
    ])
    const confirmed = result(
      { ...sshSnapshot, worktrees: [{ ...original, agents: [self] }] },
      pairedSnapshot
    )
    expect(
      confirmed.sessions.filter((session) => session.isSelf).map((session) => session.worktreeId)
    ).toEqual(['copy'])
    expect(confirmed.hosts[0]?.worktrees).toContainEqual({ worktreeId: 'idle', path: '/srv/idle' })

    const truncated = result(sshSnapshot, { ...pairedSnapshot, worktrees: [], truncated: true })
    expect(truncated.partial).toBe(true)
    expect(truncated.hosts[0]?.truncated).toBe(true)
    expect(truncated.hosts[0]?.worktrees).toEqual([])
  })
})
