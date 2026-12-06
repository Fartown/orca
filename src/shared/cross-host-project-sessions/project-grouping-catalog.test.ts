import { describe, expect, it } from 'vitest'
import { projectHostSetupProjectionFromRepos } from '../project/host-setup/project-host-setup-projection'
import type { Repo } from '../repository/repo-types'
import { makeRepo, makeSnapshot, makeWorktree } from './project-catalog-test-fixtures'
import {
  buildCrossHostProjectGrouping,
  determineMatchSource,
  groupCrossHostProjectCatalogs,
  projectCrossHostGroupingCatalogs
} from './project-equivalence'
import { projectGroupingCatalogSchema } from './project-grouping-catalog'
import type { HostCatalogSnapshot } from './types'

function projectOwnedCatalog(snapshot: HostCatalogSnapshot) {
  const [catalog] = projectCrossHostGroupingCatalogs({
    snapshots: [snapshot],
    sshTargets: [],
    pairedEnvironments: []
  })
  return projectGroupingCatalogSchema.parse(JSON.parse(JSON.stringify(catalog)))
}

describe('buildCrossHostProjectGrouping', () => {
  it('keeps host-scoped members and computes a match from each member’s own project ID', () => {
    const upstream = { owner: 'org', repo: 'notes' }
    const { rawGroups } = buildCrossHostProjectGrouping({
      snapshots: [
        makeSnapshot({
          endpointHostId: 'local',
          hostLabel: 'Dbox',
          repos: [
            makeRepo({ id: 'git', path: '/srv/git', displayName: 'Notes', upstream }),
            makeRepo({ id: 'notes', path: '/srv/notes', displayName: 'Notes', kind: 'folder' })
          ]
        }),
        makeSnapshot({
          endpointHostId: 'runtime:mini',
          hostLabel: 'Mini',
          repos: [makeRepo({ id: 'git', path: '/Users/mini/git', displayName: 'Work', upstream })]
        })
      ],
      sshTargets: [],
      pairedEnvironments: [],
      mergeMode: 'default'
    })

    expect(rawGroups.map((group) => group.entries.map((entry) => entry.internalRepoId))).toEqual([
      ['local\0git', 'local\0notes', 'runtime:mini\0git']
    ])
    const [dboxGit, dboxFolder, miniGit] = rawGroups[0]!.entries
    expect(
      [dboxGit, dboxFolder].map((anchor) =>
        determineMatchSource({
          entry: miniGit,
          anchorRepoInternalId: anchor.internalRepoId,
          referenceProjectId: anchor.authoritativeProjectId,
          mergeMode: 'default'
        })
      )
    ).toEqual(['project_id', 'sidebar_name_group'])
  })
})

describe('cross-host project grouping catalogs', () => {
  it('keeps separate repository identities when a local and SSH row share a raw repo id', () => {
    const dbox = projectOwnedCatalog(
      makeSnapshot({
        endpointHostId: 'local',
        hostLabel: 'Dbox',
        repos: [
          makeRepo({
            id: 'repo',
            path: '/home/private',
            displayName: 'Private',
            upstream: { owner: 'org', repo: 'private' }
          }),
          makeRepo({
            id: 'repo',
            path: '/srv/public',
            displayName: 'Public',
            executionHostId: 'ssh:edge',
            upstream: { owner: 'org', repo: 'public' }
          })
        ]
      })
    )
    const mini = projectOwnedCatalog(
      makeSnapshot({
        endpointHostId: 'local',
        hostLabel: 'Mini',
        repos: [
          makeRepo({
            id: 'mini-public',
            path: '/home/public',
            displayName: 'Another name',
            upstream: { owner: 'org', repo: 'public' }
          })
        ]
      })
    )
    const shared = groupCrossHostProjectCatalogs([
      { ownerId: 'dbox', catalog: dbox },
      { ownerId: 'mini', catalog: mini }
    ]).find(({ entries }) => entries.some(({ ownerId }) => ownerId === 'mini'))
    expect(
      shared?.entries.map(({ ownerId, rawHostId, rawRepoId }) => [ownerId, rawHostId, rawRepoId])
    ).toEqual([
      ['dbox', 'ssh:edge', 'repo'],
      ['mini', 'local', 'mini-public']
    ])
  })

  it('matches same-remote and remote-less same-name projects from owned catalogs, using each anchor ID', () => {
    const upstream = { owner: 'org', repo: 'notes' }
    const dbox = projectOwnedCatalog(
      makeSnapshot({
        endpointHostId: 'local',
        hostLabel: 'Dbox',
        repos: [
          makeRepo({ id: 'git', path: '/srv/private/git', displayName: 'Notes', upstream }),
          makeRepo({
            id: 'notes',
            path: '/srv/private/notes',
            displayName: 'Notes',
            kind: 'folder'
          })
        ]
      })
    )
    const mini = projectOwnedCatalog(
      makeSnapshot({
        endpointHostId: 'local',
        hostLabel: 'Mini',
        repos: [
          makeRepo({
            id: 'git',
            path: '/Users/mini/private/notes',
            displayName: 'Work',
            gitRemoteIdentity: {
              canonicalKey: 'github.com/org/notes',
              remoteName: 'origin',
              remoteUrl: 'https://github.com/org/notes.git'
            }
          }),
          makeRepo({ id: 'notes', path: '/Users/mini/private/scratch', displayName: 'Notes' })
        ]
      })
    )

    expect(JSON.stringify({ dbox, mini })).not.toMatch(/\/private\/|https:\/\//)
    const groups = groupCrossHostProjectCatalogs([
      { ownerId: 'dbox', catalog: dbox },
      { ownerId: 'mini', catalog: mini }
    ])
    expect(
      groups.map(({ entries }) => entries.map(({ ownerId, rawRepoId }) => [ownerId, rawRepoId]))
    ).toEqual([
      [
        ['dbox', 'git'],
        ['dbox', 'notes'],
        ['mini', 'git'],
        ['mini', 'notes']
      ]
    ])
    const [dboxGit, dboxFolder, miniGit] = groups[0]!.entries
    expect(new Set(groups[0]!.entries.map(({ internalRepoId }) => internalRepoId)).size).toBe(4)
    expect(
      [dboxGit, dboxFolder].map((anchor) =>
        determineMatchSource({
          entry: miniGit,
          anchorRepoInternalId: anchor.internalRepoId,
          referenceProjectId: anchor.authoritativeProjectId,
          mergeMode: 'default'
        })
      )
    ).toEqual(['project_id', 'sidebar_name_group'])
  })

  it('preserves unset, cleared and assigned groups and inherits using the lookup identity', () => {
    const upstream = { owner: 'org', repo: 'repo' }
    const dboxRepo = makeRepo({
      id: 'anchor',
      path: '/srv/anchor',
      displayName: 'Orca',
      upstream,
      projectGroupId: 'infra'
    })
    const miniRepos = [
      makeRepo({
        id: 'clear',
        path: '/mini/clear',
        displayName: 'Orca',
        upstream,
        projectGroupId: null
      }),
      makeRepo({ id: 'inherit', path: '/mini/inherit', displayName: 'Orca', upstream }),
      makeRepo({
        id: 'other',
        path: '/mini/other',
        displayName: 'Orca',
        upstream,
        projectGroupId: 'other'
      })
    ]
    function snapshotWithProjectIds(hostLabel: string, repos: Repo[]) {
      const rows = repos.map((repo) => {
        const projected = projectHostSetupProjectionFromRepos([repo])
        const id = `stored:${repo.id}`
        return {
          project: { ...projected.projects[0]!, id },
          setup: { ...projected.setups[0]!, projectId: id }
        }
      })
      return makeSnapshot({
        endpointHostId: 'local',
        hostLabel,
        repos,
        projects: rows.map(({ project }) => project),
        setups: rows.map(({ setup }) => setup)
      })
    }
    const dbox = projectOwnedCatalog(snapshotWithProjectIds('Dbox', [dboxRepo]))
    const mini = projectOwnedCatalog(snapshotWithProjectIds('Mini', miniRepos))
    expect(mini.members.map(({ projectGroupId }) => projectGroupId)).toEqual([
      null,
      undefined,
      'other'
    ])
    expect(mini.members[1]).toMatchObject({
      authoritativeProjectId: 'stored:inherit',
      inheritanceProjectId: 'github:org/repo'
    })
    const groups = groupCrossHostProjectCatalogs([
      { ownerId: 'dbox', catalog: dbox },
      { ownerId: 'mini', catalog: mini }
    ])
    expect(
      groups.map(({ entries }) =>
        entries.map(({ rawRepoId, projectGroupId }) => [rawRepoId, projectGroupId])
      )
    ).toEqual([
      [
        ['anchor', 'infra'],
        ['inherit', 'infra']
      ],
      [['clear', null]],
      [['other', 'other']]
    ])
  })

  it('keeps independent checkouts apart using facts from the execution host', () => {
    const upstream = { owner: 'org', repo: 'orca' }
    const dbox = projectOwnedCatalog(
      makeSnapshot({
        endpointHostId: 'local',
        hostLabel: 'Dbox',
        repos: [
          makeRepo({ id: 'main', path: '/srv/orca', displayName: 'Orca', upstream }),
          makeRepo({ id: 'second', path: '/srv/orca-copy', displayName: 'Orca', upstream }),
          makeRepo({
            id: 'ssh-orca',
            path: '/srv/orca-copy',
            displayName: 'Orca',
            upstream,
            connectionId: 'devbox'
          })
        ]
      })
    )
    const mini = projectOwnedCatalog(
      makeSnapshot({
        endpointHostId: 'local',
        hostLabel: 'Mini',
        repos: [makeRepo({ id: 'main', path: '/mini/orca', displayName: 'Orca', upstream })]
      })
    )
    const groups = groupCrossHostProjectCatalogs([
      { ownerId: 'dbox', catalog: dbox },
      { ownerId: 'mini', catalog: mini }
    ])
    expect(dbox.members[2]).toMatchObject({ rawHostId: 'ssh:devbox', protectedCheckout: false })
    expect(
      groups.map(({ entries, isProtectedCheckoutGroup }) => [
        ...entries.map(({ ownerId, rawRepoId }) => `${ownerId}:${rawRepoId}`),
        isProtectedCheckoutGroup
      ])
    ).toEqual([
      ['dbox:main', true],
      ['dbox:second', true],
      ['dbox:ssh-orca', 'mini:main', false]
    ])
  })

  it('shares native folder lanes only by original group ID and separates registered folder projects', () => {
    function notesCatalog(hostLabel: string, groupIds: string[]) {
      return projectOwnedCatalog(
        makeSnapshot({
          endpointHostId: 'local',
          hostLabel,
          repos: [
            makeRepo({
              id: 'registered',
              path: '/notes/registered',
              displayName: 'Notes',
              kind: 'folder',
              projectGroupId: 'shared'
            })
          ],
          worktrees: groupIds.map((groupId) =>
            makeWorktree({
              workspaceKind: 'folder-workspace',
              worktreeId: `folder:${groupId}`,
              repoId: `folder-workspace:${groupId}`,
              path: `/notes/${groupId}`,
              repo: 'Notes'
            })
          )
        })
      )
    }
    const groups = groupCrossHostProjectCatalogs([
      { ownerId: 'dbox', catalog: notesCatalog('Dbox', ['shared']) },
      { ownerId: 'mini', catalog: notesCatalog('Mini', ['shared', 'other']) }
    ])
    expect(
      groups.map(({ entries }) => entries.map(({ ownerId, rawRepoId }) => [ownerId, rawRepoId]))
    ).toEqual([
      [
        ['dbox', 'folder-workspace:shared'],
        ['mini', 'folder-workspace:shared']
      ],
      [
        ['dbox', 'registered'],
        ['mini', 'registered']
      ],
      [['mini', 'folder-workspace:other']]
    ])
  })
})
