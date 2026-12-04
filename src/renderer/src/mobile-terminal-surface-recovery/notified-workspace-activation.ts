import {
  activateAndRevealWorkspace,
  activateAndRevealWorktree
} from '@/lib/workspace/activation/worktree-activation'
import { useAppStore } from '@/store'
import { catalogOwnsHost } from '@/store/project-groups/project-group-owner-routing'
import { selectFolderWorkspaceCopies } from '@/store/folder-workspaces/folder-workspace-record-index'
import { projectGroupIdFromRepoId } from '../../../shared/folder-workspaces/folder-workspace-worktree'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  parseRoutableExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'

function resolveNotifiedWorkspaceHostId(
  workspaceId: string,
  repoId: string,
  executionHostId?: ExecutionHostId
): ExecutionHostId | null | undefined {
  const scope = parseWorkspaceKey(workspaceId)
  if (scope?.type !== 'folder') {
    return executionHostId
  }
  const state = useAppStore.getState()
  const groupId = projectGroupIdFromRepoId(repoId)
  const owners = selectFolderWorkspaceCopies(state, scope.folderWorkspaceId)
    .filter((row) => row.projectGroupId === groupId)
    .map((row) => parseRoutableExecutionHostId(row.executionHostId))
    .filter(
      (host) =>
        host &&
        (executionHostId
          ? host.id === executionHostId
          : catalogOwnsHost(LOCAL_EXECUTION_HOST_ID, host.id))
    )
  const owner = owners.length === 1 ? owners[0] : null
  if (
    !owner ||
    (owner.kind === 'ssh' && state.sshConnectionStates.get(owner.targetId)?.status !== 'connected')
  ) {
    return null
  }
  return owner.id
}

export function getNotifiedWorkspaceTarget(
  workspaceId: string,
  repoId: string,
  eventHostId?: ExecutionHostId
) {
  const executionHostId = resolveNotifiedWorkspaceHostId(workspaceId, repoId, eventHostId)
  if (executionHostId === null) {
    return null
  }
  const exists = Boolean(useAppStore.getState().getKnownWorktreeById(workspaceId, executionHostId))
  return executionHostId && !exists ? null : { executionHostId, exists }
}

export async function refreshNotifiedWorkspaceCatalog(
  workspaceId: string,
  repoId: string,
  { executionHostId, isCurrent }: { executionHostId?: ExecutionHostId; isCurrent?: () => boolean }
): Promise<void> {
  const state = useAppStore.getState()
  if (parseWorkspaceKey(workspaceId)?.type === 'folder') {
    const host = parseExecutionHostId(executionHostId)
    const owner = {
      runtimeEnvironmentId: host?.kind === 'runtime' ? host.environmentId : null,
      throwOnError: true
    }
    await state.fetchProjectGroups(owner)
    if (isCurrent?.() !== false) {
      await state.fetchFolderWorkspaces(owner)
    }
  } else {
    await (executionHostId
      ? state.fetchWorktrees(repoId, { executionHostId })
      : state.fetchWorktrees(repoId))
  }
}

export function activateNotifiedWorkspace(
  workspaceId: string,
  options: Parameters<typeof activateAndRevealWorktree>[1]
): ReturnType<typeof activateAndRevealWorktree> {
  return parseWorkspaceKey(workspaceId)?.type === 'folder'
    ? activateAndRevealWorkspace(workspaceId, options)
    : activateAndRevealWorktree(workspaceId, options)
}
