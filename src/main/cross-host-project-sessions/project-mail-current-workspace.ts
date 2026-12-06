import { parseOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import { projectSessionMemberRef } from '../../shared/cross-host-project-sessions/project-session-pull'
import {
  folderWorkspaceRepoId,
  getFolderWorkspaceWorktreeHostId
} from '../../shared/folder-workspaces/folder-workspace-worktree'
import { folderIdOfSelector } from '../../shared/workspace/identity/workspace-scope'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { resolveOrcaSessionParty } from '../runtime/orchestration/addressing/orchestration-party'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { structuredSessionMailReach } from '../runtime/orchestration/mailbox/routing/structured-session-mail-address'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { resolveBareOrchestrationRecipient } from '../runtime/rpc/methods/orchestration/messaging/recipient-routing'
import { WORKSPACE_SELECTOR_NOT_FOUND } from '../runtime/workspaces/catalog/workspace-selector-candidates'
import { getWorktreeRouteInputsRevision } from '../workspaces/catalog/local-worktree-scan-generation'

function unavailable(message: string): OrchestrationError {
  return new OrchestrationError('runtime_unavailable', message, { effectsApplied: false })
}

export function readProjectMailRecipient(
  runtime: OrcaRuntimeService,
  db: OrchestrationDb,
  to: string
) {
  const sessionId = parseOrcaSessionAddress(to)
  if (!sessionId) {
    return { kind: 'rejected', reason: 'recipient_gone' } as const
  }
  const records = readAgentSessionRecordStore()
  if (!records) {
    throw unavailable('The project recipient session store is unavailable.')
  }
  const record = records.getRecord(sessionId)
  if (!record) {
    if (records.isSessionUnreadable?.(sessionId)) {
      throw unavailable('The canonical project recipient could not be read.')
    }
    return { kind: 'rejected', reason: 'recipient_gone' } as const
  }
  const reach = structuredSessionMailReach(records, record, db)
  if (reach.kind === 'unverifiable') {
    throw unavailable('The canonical project recipient could not be verified.')
  }
  if (reach.kind !== 'reachable') {
    return {
      kind: 'rejected',
      reason:
        reach.kind === 'ended' && reach.reason === 'worker-identity-lost'
          ? 'managed_worker'
          : 'recipient_gone'
    } as const
  }
  const party = resolveOrcaSessionParty(sessionId, db)
  if (party.terminalHandle !== null) {
    return { kind: 'rejected', reason: 'managed_worker' } as const
  }
  const recipient = resolveBareOrchestrationRecipient({ runtime, db, handle: to })
  if (!recipient.ok || recipient.to !== to || party.address !== to) {
    return { kind: 'rejected', reason: 'recipient_gone' } as const
  }
  return {
    kind: 'recipient',
    to: recipient.to,
    runId: recipient.runId,
    location: reach.session.location
  } as const
}

export async function prepareProjectMailWorkspace(
  runtime: OrcaRuntimeService,
  db: OrchestrationDb,
  to: string
) {
  await runtime.ensureStructuredAgentSessionHost()
  const recipient = readProjectMailRecipient(runtime, db, to)
  if (recipient.kind === 'rejected') {
    return undefined
  }

  const { workspaceId, executionHostId } = recipient.location
  const routeRevision = getWorktreeRouteInputsRevision()
  const target = await runtime
    .resolveRuntimeFileTarget(`id:${workspaceId}`)
    .catch((error: unknown) => {
      if (
        error instanceof Error &&
        [
          WORKSPACE_SELECTOR_NOT_FOUND,
          'selector_ambiguous',
          'worktree_execution_host_unresolved'
        ].includes(error.message)
      ) {
        return undefined
      }
      throw error
    })
  return {
    workspaceId,
    executionHostId,
    routeRevision,
    folderId: folderIdOfSelector(workspaceId),
    memberRef:
      target?.worktree.id === workspaceId &&
      target.executionHostId === executionHostId &&
      !target.worktree.isArchived &&
      !target.worktree.removalRecorded
        ? projectSessionMemberRef({ rawHostId: executionHostId, rawRepoId: target.worktree.repoId })
        : undefined
  }
}

export function currentProjectMailMemberRef(
  runtime: OrcaRuntimeService,
  workspace: Awaited<ReturnType<typeof prepareProjectMailWorkspace>>,
  recipient: Extract<ReturnType<typeof readProjectMailRecipient>, { kind: 'recipient' }>
): string | undefined {
  if (
    !workspace ||
    workspace.workspaceId !== recipient.location.workspaceId ||
    workspace.executionHostId !== recipient.location.executionHostId ||
    workspace.routeRevision !== getWorktreeRouteInputsRevision()
  ) {
    throw unavailable('The project recipient workspace changed before delivery.')
  }
  if (
    runtime
      .requireStore()
      .peekWorktreeMetaForHost?.(workspace.workspaceId, workspace.executionHostId)?.isArchived
  ) {
    return undefined
  }
  if (workspace.folderId) {
    const folder = runtime
      .listVisibleFolderWorkspaces()
      .find(
        (row) =>
          row.id === workspace.folderId &&
          getFolderWorkspaceWorktreeHostId(row) === workspace.executionHostId
      )
    if (
      !folder ||
      folder.isArchived ||
      projectSessionMemberRef({
        rawHostId: workspace.executionHostId,
        rawRepoId: folderWorkspaceRepoId(folder.projectGroupId)
      }) !== workspace.memberRef
    ) {
      return undefined
    }
  }
  return workspace.memberRef
}
