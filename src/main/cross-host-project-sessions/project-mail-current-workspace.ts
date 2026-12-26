import {
  isOrcaSessionId,
  parseOrcaSessionAddress
} from '../../shared/agent-session/identity/orca-session-address'
import { isProjectMailTerminalAddress } from '../../shared/cross-host-project-sessions/project-mail-address'
import { isLocalHookConnectionId } from '../../shared/agent-hook-listener/transport/wsl-hook-relay-contract'
import { getConnectionExecutionHostId } from '../../shared/execution-host/execution-host'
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
import { refuseClaimedWorkerTerminal } from '../runtime/orchestration/db/worker-dispatch/worker-terminal-claim'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { legacyAttachmentRefusal } from '../runtime/rpc/methods/orchestration/messaging/legacy-attachment-recipient-refusal'
import { resolveBareOrchestrationRecipient } from '../runtime/rpc/methods/orchestration/messaging/recipient-routing'
import { WORKSPACE_SELECTOR_NOT_FOUND } from '../runtime/workspaces/catalog/workspace-selector-candidates'
import { getWorktreeRouteInputsRevision } from '../workspaces/catalog/local-worktree-scan-generation'

function unavailable(message: string): OrchestrationError {
  return new OrchestrationError('runtime_unavailable', message, { effectsApplied: false })
}

function projectMailMailboxTarget(
  recipient: ReturnType<typeof resolveBareOrchestrationRecipient>,
  canonicalAddress: string
): { mailboxTo: string; runId: string | undefined } | undefined {
  if (!recipient.ok) {
    return undefined
  }
  if (recipient.to === canonicalAddress) {
    return { mailboxTo: canonicalAddress, runId: recipient.runId }
  }
  if (recipient.runId !== undefined && recipient.to === `run:${recipient.runId}`) {
    return { mailboxTo: recipient.to, runId: recipient.runId }
  }
  return undefined
}

export function readProjectMailTerminal(
  runtime: OrcaRuntimeService,
  db: OrchestrationDb,
  to: string
) {
  const verdict = runtime.getTerminalLivenessVerdict(to)
  if (verdict?.status === 'exited') {
    return { kind: 'rejected', reason: 'recipient_gone' } as const
  }
  if (verdict?.status === 'unverifiable') {
    return { kind: 'unavailable' } as const
  }
  const terminal = runtime.getOrchestrationDispatchAuthority(to)
  if (
    !terminal?.ptyId ||
    !terminal.paneKey ||
    !terminal.processIncarnation ||
    terminal.terminalHandle !== to ||
    runtime.getLiveTerminalPaneKey(to) !== terminal.paneKey
  ) {
    return { kind: 'unavailable' } as const
  }
  if (legacyAttachmentRefusal(db, to, terminal.paneKey)) {
    return { kind: 'rejected', reason: 'managed_worker' } as const
  }
  try {
    refuseClaimedWorkerTerminal(db, to, runtime, undefined, terminal.paneKey)
  } catch (error) {
    if (!(error instanceof OrchestrationError) || error.code !== 'terminal_busy') {
      throw error
    }
    return { kind: 'rejected', reason: 'managed_worker' } as const
  }
  const resource = db.workerTerminals.getWorkerTerminalResourceByProcessIncarnation(
    terminal.processIncarnation
  )
  if (resource?.ownership_state === 'owned' || resource?.ownership_state === 'transferred') {
    return { kind: 'rejected', reason: 'managed_worker' } as const
  }
  const connectionId = terminal.hostScope.kind === 'ssh' ? terminal.hostScope.targetId : null
  const currentAgentIds = new Set(
    runtime.readAgentStatusOfPanes([terminal.paneKey]).flatMap((row) => {
      const { orcaSessionId } = row
      return row.paneKey === terminal.paneKey &&
        (!row.terminalHandle || row.terminalHandle === to) &&
        row.worktreeId === terminal.worktreeId &&
        (connectionId === null
          ? isLocalHookConnectionId(row.connectionId)
          : row.connectionId === connectionId) &&
        !row.structuredHost &&
        !row.restoredUnconfirmed &&
        !row.providerSessionOnly &&
        orcaSessionId &&
        isOrcaSessionId(orcaSessionId)
        ? [orcaSessionId]
        : []
    })
  )
  const [orcaSessionId] = currentAgentIds
  return {
    kind: 'terminal',
    location: {
      workspaceId: terminal.worktreeId,
      executionHostId: getConnectionExecutionHostId(connectionId)
    },
    paneKey: terminal.paneKey,
    processIncarnation: terminal.processIncarnation,
    orcaSessionId: currentAgentIds.size === 1 ? orcaSessionId : undefined
  } as const
}

export function readProjectMailRecipient(
  runtime: OrcaRuntimeService,
  db: OrchestrationDb,
  to: string,
  expectedOrcaSessionId?: string
) {
  if (isProjectMailTerminalAddress(to)) {
    const terminal = readProjectMailTerminal(runtime, db, to)
    if (terminal.kind === 'unavailable') {
      throw unavailable('The project recipient terminal could not be verified.')
    }
    if (terminal.kind !== 'terminal') {
      return terminal
    }
    if (expectedOrcaSessionId !== undefined) {
      if (terminal.orcaSessionId === undefined) {
        throw unavailable('The project recipient terminal agent could not be verified.')
      }
      if (terminal.orcaSessionId !== expectedOrcaSessionId) {
        return { kind: 'rejected', reason: 'recipient_gone' } as const
      }
    }
    const recipient = resolveBareOrchestrationRecipient({ runtime, db, handle: to })
    const mailbox = projectMailMailboxTarget(recipient, to)
    return mailbox
      ? ({
          kind: 'recipient',
          to,
          mailboxTo: mailbox.mailboxTo,
          runId: mailbox.runId,
          location: terminal.location,
          sessionId: null,
          terminal
        } as const)
      : ({ kind: 'rejected', reason: 'recipient_gone' } as const)
  }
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
  const mailbox = party.address === to ? projectMailMailboxTarget(recipient, to) : undefined
  if (!mailbox) {
    return { kind: 'rejected', reason: 'recipient_gone' } as const
  }
  return {
    kind: 'recipient',
    to,
    mailboxTo: mailbox.mailboxTo,
    runId: mailbox.runId,
    location: reach.session.location,
    sessionId: reach.session.sessionId,
    terminal: null
  } as const
}

export async function prepareProjectMailWorkspace(
  runtime: OrcaRuntimeService,
  db: OrchestrationDb,
  to: string
) {
  if (!isProjectMailTerminalAddress(to)) {
    await runtime.ensureStructuredAgentSessionHost()
  }
  const recipient = readProjectMailRecipient(runtime, db, to)
  if (recipient.kind === 'rejected') {
    return undefined
  }

  const { workspaceId, executionHostId } = recipient.location
  const routeRevision = getWorktreeRouteInputsRevision()
  const target = await runtime
    .resolveRuntimeFileTarget(`id:${workspaceId}`)
    .catch((error: unknown) => {
      if (error instanceof Error && error.message === WORKSPACE_SELECTOR_NOT_FOUND) {
        return undefined
      }
      if (
        error instanceof Error &&
        ['selector_ambiguous', 'worktree_execution_host_unresolved'].includes(error.message)
      ) {
        throw unavailable('The project recipient workspace host could not be verified.')
      }
      throw error
    })
  return {
    workspaceId,
    executionHostId,
    terminal: recipient.terminal,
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

export type ProjectMailRecipient = Extract<
  ReturnType<typeof readProjectMailRecipient>,
  { kind: 'recipient' }
>

export function currentProjectMailMemberRef(
  runtime: OrcaRuntimeService,
  workspace: Awaited<ReturnType<typeof prepareProjectMailWorkspace>>,
  recipient: ProjectMailRecipient
): string | undefined {
  if (
    !workspace ||
    workspace.workspaceId !== recipient.location.workspaceId ||
    workspace.executionHostId !== recipient.location.executionHostId ||
    workspace.terminal?.processIncarnation !== recipient.terminal?.processIncarnation ||
    workspace.terminal?.paneKey !== recipient.terminal?.paneKey ||
    workspace.terminal?.orcaSessionId !== recipient.terminal?.orcaSessionId ||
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
