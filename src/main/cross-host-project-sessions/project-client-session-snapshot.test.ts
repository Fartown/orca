import { describe, expect, it, vi } from 'vitest'
import type {
  ProjectGroupingCatalog,
  ProjectGroupingMember
} from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { projectSessionSnapshotContent } from '../../shared/cross-host-project-sessions/project-session-pull'
import {
  buildProjectClientSessionSnapshot,
  projectClientSessionMatches
} from './project-client-session-snapshot'

function member(
  rawRepoId: string,
  repoDisplayName: string,
  changes?: Partial<ProjectGroupingMember>
): ProjectGroupingMember {
  return {
    rawHostId: 'local',
    rawRepoId,
    rawProjectId: rawRepoId,
    authoritativeProjectId: null,
    inheritanceProjectId: null,
    projectDisplayName: repoDisplayName,
    repoDisplayName,
    protectedCheckout: false,
    ...changes
  }
}

function catalog(...members: ProjectGroupingMember[]): ProjectGroupingCatalog {
  return { members, folderGroupNames: [] }
}

function workspace(
  repoId: string,
  orcaSessionId: string,
  hostId: 'local' | 'ssh:fixture' = 'local'
) {
  return {
    repoId,
    worktreeId: `repo::${repoId}`,
    hostId,
    isArchived: false,
    agents: [
      {
        address: `orca_session_id:${orcaSessionId}`,
        orcaSessionId,
        paneKey: 'tab_chat:leaf_chat',
        state: 'working' as const,
        updatedAt: 10,
        agentType: 'codex',
        prompt: 'private-prompt',
        toolInput: 'private-input',
        lastAssistantMessage: 'private-reply'
      }
    ]
  }
}

describe('project client summary projection', () => {
  it('filters to each host-qualified sidebar match before applying the limits', () => {
    const dbox = catalog(
      member('folder-a', 'notes'),
      member('fork-dbox', 'engine', { authoritativeProjectId: 'same-git' }),
      member('independent-dbox', 'separate', {
        authoritativeProjectId: 'independent-git',
        protectedCheckout: true
      })
    )
    const mini = catalog(
      member('notes-a', 'private twin'),
      member('notes-a', 'notes', { rawHostId: 'ssh:fixture' }),
      member('fork-mini', 'engine', { authoritativeProjectId: 'same-git' }),
      member('independent-mini', 'separate', {
        authoritativeProjectId: 'independent-git',
        protectedCheckout: true
      })
    )
    const matches = projectClientSessionMatches(dbox, mini)
    const { sessions, moreSessions } = buildProjectClientSessionSnapshot(matches, [
      ...Array.from({ length: 105 }, (_, index) => workspace('notes-a', `private-${index}`)),
      workspace('notes-a', 'shared-ssh', 'ssh:fixture'),
      workspace('fork-mini', 'shared-git'),
      workspace('independent-mini', 'private-protected'),
      workspace('notes-a', 'ambiguous'),
      workspace('notes-a', 'ambiguous', 'ssh:fixture')
    ])
    expect(moreSessions).toBe(false)
    expect(
      sessions.map(({ address, miniMemberRef, dboxMatches }) => ({
        address,
        miniMemberRef,
        dboxMatches
      }))
    ).toEqual([
      {
        address: 'orca_session_id:shared-git',
        miniMemberRef: '["local","fork-mini"]',
        dboxMatches: [{ memberRef: '["local","fork-dbox"]', matchSource: 'project_id' }]
      },
      {
        address: 'orca_session_id:shared-ssh',
        miniMemberRef: '["ssh:fixture","notes-a"]',
        dboxMatches: [{ memberRef: '["local","folder-a"]', matchSource: 'sidebar_name_group' }]
      }
    ])
    expect(projectSessionSnapshotContent(sessions, false)).not.toContain('private-')
  })

  it('only publishes connected terminal addresses whose authority matches the exact pane and project workspace', () => {
    const matches = projectClientSessionMatches(
      catalog(member('d', 'Notes')),
      catalog(member('m', 'Notes'))
    )
    const row = workspace('m', 'first')
    const [agent] = row.agents
    const ptyAgent = {
      ...agent,
      address: 'term_current',
      paneKey: 'tab_term:leaf_term',
      hasLivePty: true as const
    }
    row.agents = [
      ptyAgent,
      { ...ptyAgent, address: 'term_foreign' },
      { ...ptyAgent, address: 'term_worker' },
      { ...ptyAgent, address: 'term_invented', orcaSessionId: 'terminal_identity_decoy' }
    ]
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the terminal source uses only these runtime authority readers.
    const runtime = {
      getRuntimeId: () => 'runtime_fixture',
      getOrchestrationDb: () => ({
        remoteStops: {
          findActiveRemoteAttachmentForPane: () => undefined,
          findLatestRemoteAttachmentForTerminal: () => undefined
        },
        dispatchLookup: { findActiveDispatchForAssignee: () => undefined },
        db: { prepare: () => ({ get: () => undefined }) },
        workerTerminals: {
          getWorkerTerminalResourceByProcessIncarnation: (incarnation: string) =>
            incarnation === 'term_worker' ? { ownership_state: 'owned' } : undefined
        }
      }),
      getTerminalLivenessVerdict: () => null,
      getOrchestrationDispatchAuthority: (address: string) =>
        address === 'term_invented'
          ? null
          : {
              ptyId: address,
              terminalHandle: address,
              paneKey: ptyAgent.paneKey,
              worktreeId: row.worktreeId,
              processIncarnation: address,
              hostScope:
                address === 'term_foreign'
                  ? { kind: 'ssh', targetId: 'fixture' }
                  : { kind: 'local', hostId: 'local' }
            },
      getLiveTerminalPaneKey: () => ptyAgent.paneKey,
      readAgentStatusOfPanes: vi.fn(() => [
        {
          paneKey: ptyAgent.paneKey,
          terminalHandle: ptyAgent.address,
          worktreeId: row.worktreeId,
          connectionId: null,
          orcaSessionId: 'terminal_identity'
        }
      ])
    } as unknown as OrcaRuntimeService

    expect(buildProjectClientSessionSnapshot(matches, [row]).sessions).toEqual([])
    const { sessions } = buildProjectClientSessionSnapshot(matches, [row], runtime)
    expect(sessions.map(({ address, orcaSessionId }) => ({ address, orcaSessionId }))).toEqual([
      { address: 'term_current', orcaSessionId: 'terminal_identity' }
    ])
  })

  it('caps the digest content in UTF-8 bytes even when fewer than 100 sessions fit', () => {
    const label = '书'.repeat(490)
    const matches = projectClientSessionMatches(
      catalog(member('d', label)),
      catalog(member('m', label))
    )
    const rows = Array.from({ length: 100 }, (_, index) => workspace('m', `public-${index}`))
    const { sessions, moreSessions } = buildProjectClientSessionSnapshot(matches, rows)
    expect(sessions.length).toBeGreaterThan(0)
    expect(sessions.length).toBeLessThan(100)
    expect(moreSessions).toBe(true)
    expect(Buffer.byteLength(projectSessionSnapshotContent(sessions, true))).toBeLessThanOrEqual(
      32768
    )
  })
})
