import { describe, expect, it } from 'vitest'
import type { Repo } from '../repository/repo-types'
import type { RuntimeWorktreePsSummary } from '../worktree/catalog/runtime-worktree-contracts'
import { ProjectEquivalenceError, resolveCrossHostProjectEquivalence } from './project-equivalence'
import type {
  CallerIdentityContext,
  HostCatalogSnapshot,
  PairedEnvironmentDescriptor,
  SshTargetSnapshot
} from './types'

function makeRepo(overrides: Partial<Repo> & Pick<Repo, 'id' | 'path' | 'displayName'>): Repo {
  return {
    badgeColor: '#3b82f6',
    addedAt: 1000,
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
    lastOutputAt: 1000,
    preview: '',
    status: 'active',
    agents: [],
    ...overrides
  }
}

function makeSnapshot(
  overrides: Partial<HostCatalogSnapshot> &
    Pick<HostCatalogSnapshot, 'endpointHostId' | 'hostLabel'>
): HostCatalogSnapshot {
  return {
    environmentId: null,
    environmentName: null,
    repos: [],
    projects: [],
    setups: [],
    projectGroups: [],
    worktrees: [],
    truncated: false,
    ...overrides
  }
}

const DEFAULT_CALLER: CallerIdentityContext = {
  cwd: '/Users/alice/work/orca',
  isRemote: false,
  callerExecutionHostId: 'local',
  callerWorkspaceIds: []
}

describe('resolveCrossHostProjectEquivalence', () => {
  it('prevents cross-host repo.id / synthetic project.id collision in strict mode', () => {
    const localSnap = makeSnapshot({
      endpointHostId: 'local',
      hostLabel: 'Mac-Mini',
      repos: [makeRepo({ id: 'repo-1', path: '/Users/alice/app-a', displayName: 'Alpha' })],
      worktrees: [
        makeWorktree({
          worktreeId: 'wt-a',
          repoId: 'repo-1',
          path: '/Users/alice/app-a',
          repo: 'Alpha'
        })
      ]
    })
    const dboxSnap = makeSnapshot({
      endpointHostId: 'runtime:env-dbox',
      hostLabel: 'Dbox',
      environmentId: 'env-dbox',
      environmentName: 'Dbox',
      repos: [makeRepo({ id: 'repo-1', path: '/home/dev/app-b', displayName: 'Beta' })],
      worktrees: [
        makeWorktree({
          worktreeId: 'wt-b',
          repoId: 'repo-1',
          path: '/home/dev/app-b',
          repo: 'Beta'
        })
      ]
    })

    const resolved = resolveCrossHostProjectEquivalence({
      snapshots: [localSnap, dboxSnap],
      sshTargets: [],
      pairedEnvironments: [{ id: 'env-dbox', name: 'Dbox' }],
      caller: { ...DEFAULT_CALLER, cwd: '/Users/alice/app-a' },
      mergeMode: 'strict_project_id'
    })

    expect(resolved.matchedRepos).toHaveLength(1)
    expect(resolved.matchedRepos[0]?.entry.effectiveHostId).toBe('local')
    expect(resolved.project.projectSelector).toMatch(/^host-project:/)
    expect(resolved.project.projectSelector).not.toContain('\0')
  })

  it('round-trips printable host-project selectors for ambiguous same-named remote-less repos', () => {
    const localSnap = makeSnapshot({
      endpointHostId: 'local',
      hostLabel: 'Mac-Mini',
      repos: [makeRepo({ id: 'repo-1', path: '/Users/alice/scratch', displayName: 'Scratch' })]
    })
    const dboxSnap = makeSnapshot({
      endpointHostId: 'runtime:env-dbox',
      hostLabel: 'Dbox',
      environmentId: 'env-dbox',
      environmentName: 'Dbox',
      repos: [makeRepo({ id: 'repo-1', path: '/home/dev/scratch', displayName: 'Scratch' })]
    })

    let thrown: ProjectEquivalenceError | null = null
    try {
      resolveCrossHostProjectEquivalence({
        snapshots: [localSnap, dboxSnap],
        sshTargets: [],
        pairedEnvironments: [{ id: 'env-dbox', name: 'Dbox' }],
        caller: { ...DEFAULT_CALLER, cwd: '/tmp' },
        projectSelector: 'Scratch',
        mergeMode: 'strict_project_id'
      })
    } catch (error) {
      if (!(error instanceof ProjectEquivalenceError)) {
        throw error
      }
      thrown = error
    }

    expect(thrown).toBeInstanceOf(ProjectEquivalenceError)
    expect(thrown?.code).toBe('ambiguous_project')
    const candidates = thrown?.data?.candidates ?? []
    expect(candidates).toHaveLength(2)
    expect(candidates.every((c) => c.projectSelector.startsWith('host-project:'))).toBe(true)
    expect(candidates.every((c) => !c.projectSelector.includes('\0'))).toBe(true)

    // Passing each candidate verbatim back into --project deterministically selects its exact host.
    for (const candidate of candidates) {
      const picked = resolveCrossHostProjectEquivalence({
        snapshots: [localSnap, dboxSnap],
        sshTargets: [],
        pairedEnvironments: [{ id: 'env-dbox', name: 'Dbox' }],
        caller: { ...DEFAULT_CALLER, cwd: '/Users/alice/scratch' },
        projectSelector: candidate.projectSelector,
        mergeMode: 'strict_project_id'
      })
      expect(picked.matchedRepos).toHaveLength(1)
      expect(picked.matchedRepos[0]?.entry.effectiveHostId).toBe(candidate.hostIds[0])
    }
  })

  it('round-trips mixed multi-checkout distribution (A has 2 protected checkouts, B has 1 normal checkout)', () => {
    const gitRemote = {
      provider: 'github' as const,
      host: 'github.com',
      owner: 'org',
      repo: 'orca',
      canonicalKey: 'github.com/org/orca',
      remoteName: 'origin',
      remoteUrl: 'https://github.com/org/orca.git'
    }
    const localSnap = makeSnapshot({
      endpointHostId: 'local',
      hostLabel: 'Mac-Mini',
      repos: [
        makeRepo({
          id: 'repo-a1',
          path: '/Users/alice/work/orca-1',
          displayName: 'orca',
          gitRemoteIdentity: gitRemote
        }),
        makeRepo({
          id: 'repo-a2',
          path: '/Users/alice/work/orca-2',
          displayName: 'orca',
          gitRemoteIdentity: gitRemote
        })
      ]
    })
    const dboxSnap = makeSnapshot({
      endpointHostId: 'runtime:env-dbox',
      hostLabel: 'Dbox',
      environmentId: 'env-dbox',
      environmentName: 'Dbox',
      repos: [
        makeRepo({
          id: 'repo-b1',
          path: '/home/dev/orca',
          displayName: 'orca',
          gitRemoteIdentity: gitRemote
        })
      ]
    })

    let thrown: ProjectEquivalenceError | null = null
    try {
      resolveCrossHostProjectEquivalence({
        snapshots: [localSnap, dboxSnap],
        sshTargets: [],
        pairedEnvironments: [{ id: 'env-dbox', name: 'Dbox' }],
        caller: { ...DEFAULT_CALLER, cwd: '/tmp' },
        projectSelector: 'orca',
        mergeMode: 'default'
      })
    } catch (error) {
      if (!(error instanceof ProjectEquivalenceError)) {
        throw error
      }
      thrown = error
    }

    expect(thrown).toBeInstanceOf(ProjectEquivalenceError)
    expect(thrown?.code).toBe('ambiguous_project')
    const candidates = thrown?.data?.candidates ?? []
    expect(candidates).toHaveLength(3)

    const checkoutSelectors = candidates.filter((c) =>
      c.projectSelector.startsWith('host-checkout:')
    )
    const defaultSelectors = candidates.filter((c) =>
      c.projectSelector.startsWith('project-default:')
    )
    expect(checkoutSelectors).toHaveLength(2)
    expect(defaultSelectors).toHaveLength(1)
    expect(defaultSelectors[0]?.hostIds).toEqual(['runtime:env-dbox'])

    // Every single one of the 3 candidates round-trips cleanly back to its exact logical group.
    for (const candidate of candidates) {
      const picked = resolveCrossHostProjectEquivalence({
        snapshots: [localSnap, dboxSnap],
        sshTargets: [],
        pairedEnvironments: [{ id: 'env-dbox', name: 'Dbox' }],
        caller: { ...DEFAULT_CALLER, cwd: '/tmp' },
        projectSelector: candidate.projectSelector,
        mergeMode: 'default'
      })
      expect(picked.project.projectSelector).toBe(candidate.projectSelector)
      expect(picked.matchedRepos).toHaveLength(1)
      expect(picked.matchedRepos[0]?.entry.effectiveHostId).toBe(candidate.hostIds[0])
    }
  })

  it('preserves sidebar group boundaries unless loose matching is explicitly requested', () => {
    const localSnap = makeSnapshot({
      endpointHostId: 'local',
      hostLabel: 'Mac-Mini',
      repos: [
        makeRepo({
          id: 'r-local',
          path: '/Users/alice/myproj',
          displayName: 'myproj',
          projectGroupId: 'grp-1'
        })
      ]
    })
    const dboxSnap = makeSnapshot({
      endpointHostId: 'runtime:env-dbox',
      hostLabel: 'Dbox',
      environmentId: 'env-dbox',
      environmentName: 'Dbox',
      repos: [
        makeRepo({
          id: 'r-dbox',
          path: '/home/dev/myproj',
          displayName: 'myproj',
          projectGroupId: 'grp-2'
        })
      ]
    })

    // Default sidebar merge isolates different native project groups.
    const defaultRes = resolveCrossHostProjectEquivalence({
      snapshots: [localSnap, dboxSnap],
      sshTargets: [],
      pairedEnvironments: [{ id: 'env-dbox', name: 'Dbox' }],
      caller: { ...DEFAULT_CALLER, cwd: '/Users/alice/myproj' },
      mergeMode: 'default'
    })
    expect(defaultRes.matchedRepos).toHaveLength(1)

    const sharedGroupRes = resolveCrossHostProjectEquivalence({
      snapshots: [
        localSnap,
        { ...dboxSnap, repos: dboxSnap.repos.map((repo) => ({ ...repo, projectGroupId: 'grp-1' })) }
      ],
      sshTargets: [],
      pairedEnvironments: [{ id: 'env-dbox', name: 'Dbox' }],
      caller: { ...DEFAULT_CALLER, cwd: '/Users/alice/myproj' },
      mergeMode: 'default'
    })
    expect(
      sharedGroupRes.matchedRepos.map(({ entry, matchSource }) => [entry.rawRepoId, matchSource])
    ).toEqual([
      ['r-local', 'anchor'],
      ['r-dbox', 'sidebar_name_group']
    ])

    // Loose name merge ignores group boundaries and merges both hosts.
    const looseRes = resolveCrossHostProjectEquivalence({
      snapshots: [localSnap, dboxSnap],
      sshTargets: [],
      pairedEnvironments: [{ id: 'env-dbox', name: 'Dbox' }],
      caller: { ...DEFAULT_CALLER, cwd: '/Users/alice/myproj' },
      mergeMode: 'loose_name'
    })
    expect(looseRes.matchedRepos).toHaveLength(2)
    expect(looseRes.matchedRepos.map((m) => m.matchSource).sort()).toEqual(['anchor', 'loose_name'])
  })

  it('labels a Git match to a same-name folder anchor by the sidebar group', () => {
    const request = {
      snapshots: [
        makeSnapshot({
          endpointHostId: 'local',
          hostLabel: 'Dbox',
          repos: [
            makeRepo({ id: 'folder', path: '/srv/notes', displayName: 'Notes', kind: 'folder' })
          ]
        }),
        makeSnapshot({
          endpointHostId: 'runtime:mini',
          hostLabel: 'Mini',
          repos: [
            makeRepo({
              id: 'git',
              path: '/Users/alice/notes',
              displayName: 'Notes',
              upstream: { owner: 'org', repo: 'notes' }
            })
          ]
        })
      ],
      sshTargets: [],
      pairedEnvironments: [],
      caller: { ...DEFAULT_CALLER, cwd: '/srv/notes' },
      mergeMode: 'default' as const
    }
    const anchoredMatches = [
      ['folder', 'anchor'],
      ['git', 'sidebar_name_group']
    ]
    const implicit = resolveCrossHostProjectEquivalence(request)
    expect(
      implicit.matchedRepos.map(({ entry, matchSource }) => [entry.rawRepoId, matchSource])
    ).toEqual(anchoredMatches)
    const explicit = resolveCrossHostProjectEquivalence({
      ...request,
      projectSelector: 'github:org/notes'
    })
    expect(
      explicit.matchedRepos.map(({ entry, matchSource }) => [entry.rawRepoId, matchSource])
    ).toEqual(anchoredMatches)
    const unanchored = resolveCrossHostProjectEquivalence({
      ...request,
      caller: { ...DEFAULT_CALLER, cwd: '/tmp' },
      projectSelector: 'github:org/notes'
    })
    expect(
      unanchored.matchedRepos.map(({ entry, matchSource }) => [entry.rawRepoId, matchSource])
    ).toEqual([
      ['folder', 'sidebar_name_group'],
      ['git', 'project_id']
    ])
  })

  it('inherits sidebar groups for same-remote copies and keeps all their names in loose matching', () => {
    const upstream = { owner: 'org', repo: 'orca' }
    const snapshots = [
      makeSnapshot({
        endpointHostId: 'local',
        hostLabel: 'Local',
        repos: [
          makeRepo({
            id: 'orca',
            path: '/dev/orca',
            displayName: 'Orca',
            upstream,
            projectGroupId: 'g'
          }),
          makeRepo({
            id: 'scratch',
            path: '/dev/scratch',
            displayName: 'Orca',
            projectGroupId: 'g'
          })
        ]
      }),
      makeSnapshot({
        endpointHostId: 'runtime:paired',
        hostLabel: 'Paired',
        repos: [
          makeRepo({ id: 'copy', path: '/srv/copy', displayName: 'Alias', upstream }),
          makeRepo({ id: 'loose', path: '/srv/loose', displayName: 'Alias' })
        ]
      })
    ]
    const request = {
      snapshots,
      sshTargets: [],
      pairedEnvironments: [],
      caller: { ...DEFAULT_CALLER, cwd: '/dev/orca' }
    }
    const normal = resolveCrossHostProjectEquivalence({ ...request, mergeMode: 'default' })
    expect(normal.matchedRepos.map(({ entry }) => entry.rawRepoId).sort()).toEqual([
      'copy',
      'orca',
      'scratch'
    ])

    const loose = resolveCrossHostProjectEquivalence({ ...request, mergeMode: 'loose_name' })
    expect(
      loose.matchedRepos.map(({ entry, matchSource }) => [entry.rawRepoId, matchSource]).sort()
    ).toEqual([
      ['copy', 'project_id'],
      ['loose', 'loose_name'],
      ['orca', 'anchor'],
      ['scratch', 'loose_name']
    ])
    const selected = resolveCrossHostProjectEquivalence({
      ...request,
      snapshots: [snapshots[0]!, { ...snapshots[1]!, repos: snapshots[1]!.repos.toReversed() }],
      projectSelector: loose.project.projectSelector,
      mergeMode: 'loose_name'
    })
    expect(selected.matchedRepos.map(({ entry }) => entry.rawRepoId).sort()).toEqual([
      'copy',
      'loose',
      'orca',
      'scratch'
    ])
  })

  it('keeps SSH row when ssh.getState reports managedServer.kind === relay, and folds to runtime otherwise', () => {
    const gitRemote = {
      provider: 'github' as const,
      host: 'github.com',
      owner: 'org',
      repo: 'orca',
      canonicalKey: 'github.com/org/orca',
      remoteName: 'origin',
      remoteUrl: 'https://github.com/org/orca.git'
    }
    const localSnap = makeSnapshot({
      endpointHostId: 'local',
      hostLabel: 'Mac-Mini',
      repos: [
        makeRepo({
          id: 'r-ssh',
          path: '/srv/orca',
          displayName: 'orca',
          connectionId: 'ssh-1',
          gitRemoteIdentity: gitRemote
        })
      ],
      worktrees: [
        makeWorktree({
          worktreeId: 'wt-ssh',
          repoId: 'r-ssh',
          hostId: 'ssh:ssh-1',
          path: '/srv/orca',
          repo: 'orca'
        })
      ]
    })
    const runtimeSnap = makeSnapshot({
      endpointHostId: 'runtime:env-1',
      hostLabel: 'Env-1',
      environmentId: 'env-1',
      environmentName: 'Env-1',
      repos: [
        makeRepo({
          id: 'r-other-checkout',
          path: '/srv/other-checkout',
          displayName: 'orca',
          gitRemoteIdentity: gitRemote
        }),
        makeRepo({
          id: 'r-remote',
          path: '/srv/orca',
          displayName: 'orca',
          gitRemoteIdentity: gitRemote
        })
      ],
      worktrees: [
        makeWorktree({
          worktreeId: 'wt-remote',
          repoId: 'r-remote',
          path: '/srv/orca',
          repo: 'orca'
        })
      ]
    })
    const envs: PairedEnvironmentDescriptor[] = [
      { id: 'env-1', name: 'Env-1', orcadDeployment: { kind: 'ssh', sshTargetId: 'ssh-1' } }
    ]

    // Case 1: relay active -> keep ssh:ssh-1, fold away runtime:env-1.
    const relayTargets: SshTargetSnapshot[] = [
      {
        id: 'ssh-1',
        name: 'My-Dbox-SSH',
        connected: true,
        managedServer: true,
        state: { managedServer: { kind: 'relay', reason: 'orcad_unavailable' } }
      }
    ]
    const relayRes = resolveCrossHostProjectEquivalence({
      snapshots: [localSnap, runtimeSnap],
      sshTargets: relayTargets,
      pairedEnvironments: envs,
      caller: { ...DEFAULT_CALLER, callerExecutionHostId: 'ssh:ssh-1', cwd: '/srv/orca' },
      mergeMode: 'default'
    })
    expect(relayRes.matchedRepos).toHaveLength(1)
    expect(relayRes.matchedRepos[0]?.entry.effectiveHostId).toBe('ssh:ssh-1')

    // Case 2: managed orcad active (not relay) -> fold ssh:ssh-1 into runtime:env-1 with SSH display label.
    const orcadTargets: SshTargetSnapshot[] = [
      {
        id: 'ssh-1',
        name: 'My-Dbox-SSH',
        connected: true,
        managedServer: true,
        state: { managedServer: { kind: 'managed', environmentId: 'env-1' } }
      }
    ]
    const orcadRes = resolveCrossHostProjectEquivalence({
      snapshots: [localSnap, runtimeSnap],
      sshTargets: orcadTargets,
      pairedEnvironments: envs,
      caller: { ...DEFAULT_CALLER, callerExecutionHostId: 'ssh:ssh-1', cwd: '/srv/orca' },
      mergeMode: 'default'
    })
    expect(orcadRes.matchedRepos).toHaveLength(1)
    expect(orcadRes.matchedRepos[0]?.entry.effectiveHostId).toBe('runtime:env-1')
    expect(orcadRes.matchedRepos[0]?.entry.repo.path).toBe('/srv/orca')
    expect(orcadRes.project.projectSelector).toBe(
      'host-checkout:runtime%3Aenv-1/github%3Aorg%2Forca/r-remote'
    )
    expect(orcadRes.matchedRepos[0]?.entry.hostLabel).toBe('My-Dbox-SSH')
    expect(orcadRes.anchorRawHostId).toBe('ssh:ssh-1')
    expect(orcadRes.anchorEffectiveHostId).toBe('runtime:env-1')
  })

  it('groups Folder Workspaces by native lane while preserving host-scoped row identities', () => {
    const localSnap = makeSnapshot({
      endpointHostId: 'local',
      hostLabel: 'Mac-Mini',
      repos: [
        makeRepo({
          id: 'registered-folder',
          kind: 'folder',
          path: '/Users/alice/scratch',
          displayName: 'Notes',
          projectGroupId: 'grp-notes'
        })
      ],
      worktrees: [
        makeWorktree({
          workspaceKind: 'folder-workspace',
          worktreeId: 'folder:notes-1',
          repoId: 'folder-workspace:grp-notes',
          path: '/Users/alice/notes',
          repo: 'Notes'
        })
      ]
    })
    const remoteSnap = makeSnapshot({
      endpointHostId: 'runtime:dbox',
      hostLabel: 'Dbox',
      worktrees: [
        makeWorktree({
          worktreeId: 'folder:notes-1',
          repoId: 'folder-workspace:grp-notes',
          path: '/srv/notes',
          repo: 'Notes'
        }),
        makeWorktree({
          workspaceKind: 'folder-workspace',
          worktreeId: 'folder:notes-2',
          repoId: 'folder-workspace:grp-other',
          path: '/srv/other-notes',
          repo: 'Notes'
        })
      ]
    })

    const request = {
      snapshots: [localSnap, remoteSnap],
      sshTargets: [],
      pairedEnvironments: [],
      caller: {
        ...DEFAULT_CALLER,
        cwd: '/Users/alice/notes',
        callerWorkspaceIds: ['folder:notes-1']
      },
      mergeMode: 'default' as const
    }

    const res = resolveCrossHostProjectEquivalence(request)
    expect(res.matchedRepos.map(({ entry }) => [entry.rawHostId, entry.rawRepoId])).toEqual([
      ['local', 'folder-workspace:grp-notes'],
      ['runtime:dbox', 'folder-workspace:grp-notes']
    ])
    expect(
      res.matchedWorktrees.map(({ entry, matchSource }) => [
        entry.rawHostId,
        entry.worktree.worktreeId,
        matchSource
      ])
    ).toEqual([
      ['local', 'folder:notes-1', 'anchor'],
      ['runtime:dbox', 'folder:notes-1', 'sidebar_name_group']
    ])
    expect(res.project.displayName).toBe('Notes')
    expect(res.project.projectSelector).toBe('host-project:local/folder-workspace%3Agrp-notes')

    for (const projectSelector of [
      'host-project:local/folder-workspace%3Agrp-notes',
      'host-project:runtime%3Adbox/folder-workspace%3Agrp-notes'
    ]) {
      const explicit = resolveCrossHostProjectEquivalence({
        ...request,
        caller: DEFAULT_CALLER,
        projectSelector
      })
      expect(explicit.matchedRepos.map(({ entry }) => entry.rawHostId)).toEqual([
        'local',
        'runtime:dbox'
      ])
    }
    const strict = resolveCrossHostProjectEquivalence({
      ...request,
      mergeMode: 'strict_project_id'
    })
    expect(strict.matchedRepos.map(({ entry }) => entry.rawHostId)).toEqual(['local'])
    const loose = resolveCrossHostProjectEquivalence({ ...request, mergeMode: 'loose_name' })
    expect(loose.matchedRepos.map(({ entry }) => entry.rawRepoId)).toEqual([
      'folder-workspace:grp-notes',
      'registered-folder',
      'folder-workspace:grp-notes',
      'folder-workspace:grp-other'
    ])

    expect(() =>
      resolveCrossHostProjectEquivalence({
        snapshots: [
          {
            ...localSnap,
            repos: [
              makeRepo({ id: 'git', path: '/Users/alice/notes', displayName: 'Git checkout' })
            ]
          }
        ],
        sshTargets: [],
        pairedEnvironments: [],
        caller: { ...DEFAULT_CALLER, cwd: '/Users/alice/notes' },
        mergeMode: 'default'
      })
    ).toThrow(expect.objectContaining({ code: 'ambiguous_project' }))
  })

  it('folds managed SSH Folder Workspace anchors by group when workspace order changes', () => {
    const folderA = makeWorktree({
      workspaceKind: 'folder-workspace',
      worktreeId: 'folder:a',
      repoId: 'folder-workspace:grp-notes',
      path: '/srv/notes/a',
      repo: 'Notes'
    })
    const folderB = { ...folderA, worktreeId: 'folder:b', path: '/srv/notes/b' }
    const other = {
      ...folderA,
      worktreeId: 'folder:other',
      repoId: 'folder-workspace:grp-other'
    }
    const local = makeSnapshot({
      endpointHostId: 'local',
      hostLabel: 'Desktop',
      worktrees: [folderA, folderB].map((folder) => ({ ...folder, hostId: 'ssh:host' }))
    })
    const managed = makeSnapshot({ endpointHostId: 'runtime:box', hostLabel: 'Managed box' })
    const request = {
      sshTargets: [
        {
          id: 'host',
          name: 'SSH box',
          connected: true,
          managedServer: true,
          state: { managedServer: { kind: 'managed' as const, environmentId: 'box' } }
        }
      ],
      pairedEnvironments: [
        { id: 'box', name: 'Box', orcadDeployment: { kind: 'ssh' as const, sshTargetId: 'host' } }
      ],
      caller: {
        ...DEFAULT_CALLER,
        callerExecutionHostId: 'ssh:host' as const,
        cwd: '/srv/notes/a'
      },
      mergeMode: 'default' as const
    }
    for (const worktrees of [
      [folderA, folderB, other],
      [folderB, folderA, other]
    ]) {
      const selected = resolveCrossHostProjectEquivalence({
        ...request,
        snapshots: [local, { ...managed, worktrees }]
      })
      expect(selected.anchorWorktreeId).toBe('folder:a')
      expect(selected.anchorEffectiveHostId).toBe('runtime:box')
      expect(
        selected.matchedWorktrees
          .map(({ entry }) => [entry.rawHostId, entry.worktree.worktreeId])
          .sort()
      ).toEqual([
        ['runtime:box', 'folder:a'],
        ['runtime:box', 'folder:b']
      ])
    }
    expect(() =>
      resolveCrossHostProjectEquivalence({
        ...request,
        snapshots: [local, { ...managed, worktrees: [other] }]
      })
    ).toThrow(expect.objectContaining({ code: 'project_not_found' }))
  })

  it('folds a legacy Git checkout only to a repository on the managed host', () => {
    const path = '/srv/notes'
    const local = makeSnapshot({
      endpointHostId: 'local',
      hostLabel: 'Desktop',
      repos: [
        makeRepo({ id: 'ssh-git', kind: 'git', path, displayName: 'Notes', connectionId: 'host' })
      ]
    })
    const managed = makeSnapshot({
      endpointHostId: 'runtime:box',
      hostLabel: 'Managed box',
      worktrees: [
        makeWorktree({
          workspaceKind: 'folder-workspace',
          worktreeId: 'folder:notes',
          repoId: 'folder-workspace:grp-notes',
          path,
          repo: 'Notes'
        })
      ]
    })
    const request = {
      sshTargets: [
        {
          id: 'host',
          name: 'SSH box',
          connected: true,
          managedServer: true,
          state: { managedServer: { kind: 'managed' as const, environmentId: 'box' } }
        }
      ],
      pairedEnvironments: [
        { id: 'box', name: 'Box', orcadDeployment: { kind: 'ssh' as const, sshTargetId: 'host' } }
      ],
      caller: { ...DEFAULT_CALLER, callerExecutionHostId: 'ssh:host' as const, cwd: path },
      mergeMode: 'default' as const
    }
    expect(() =>
      resolveCrossHostProjectEquivalence({
        ...request,
        snapshots: [local, managed]
      })
    ).toThrow(expect.objectContaining({ code: 'project_not_found' }))

    const valid = resolveCrossHostProjectEquivalence({
      ...request,
      snapshots: [
        local,
        { ...managed, repos: [makeRepo({ id: 'legacy-git', path, displayName: 'Notes' })] }
      ]
    })
    expect(
      valid.matchedRepos.map(({ entry, matchSource }) => [
        entry.rawHostId,
        entry.rawRepoId,
        matchSource
      ])
    ).toEqual([['runtime:box', 'legacy-git', 'anchor']])
  })
})
