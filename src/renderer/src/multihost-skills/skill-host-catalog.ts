import { useMemo } from 'react'
import { shallow } from 'zustand/shallow'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../store'
import { useTranslate } from '../i18n/use-translate'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo,
  selectDetectedWorktreesByRepo
} from '../store/workspaces/catalog/workspace-record-fields'
import { resolveQualifiedIndexedFolderWorkspace } from '../store/folder-workspaces/folder-workspace-record-index'
import { useAppStoreWithHostStatuses } from '../store/slices/runtime-status/views/use-runtime-status-view'
import {
  pickRuntimeEnvironmentSyncState,
  getReachableRuntimeEnvironmentIds
} from '../hooks/ipc-events/runtime-events/runtime-environment-subscription-selection'
import { resolveRecordOwner } from '../lib/workspace/ownership/workspace-copy-owner'
import { resolveOwner } from '../lib/workspace/ownership/resolve-owner'
import { getPairedWebClientEnvironmentId } from '../app-shell/platform/paired-web-client-host'
import { translateLocalExecutionHostLabel } from '../runtime/hosts/display/execution-host-label'
import { toRuntimeExecutionHostId } from '../../../shared/execution-host/execution-host'
import { authorityKey } from '../../../shared/execution-host/host-authority'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { getManagedOrcadSshTargetId } from '../../../shared/execution-host/managed-orcad-execution-host'
import {
  WORKBENCH_CAPABILITY,
  WORKBENCH_COMMIT_LINKS_CAPABILITY
} from '../../../shared/multihost-skills/workbench-capability'
import { lastVerifiedRuntimeStatus } from '../../../shared/remote-runtime/host-status/runtime-host-status'
import { isPairedWebClientWindow } from '../app-shell/chrome/desktop-window-chrome'
import type { AppState } from '../store/types'
import type { RuntimeStatuses } from '../store/slices/runtime-status/views/runtime-status-owner'

export type SkillHostWorkspace = { id: string; label: string; path: string; repoId?: string }
export type SkillHost = {
  id: string
  label: string
  reachable: boolean
  workbenchSupported: boolean
  reviewedLinksSupported?: boolean
  workspaces: SkillHostWorkspace[]
  pairingRevision?: number
}

function reachableIds(state: AppState, statuses: RuntimeStatuses): Set<string> {
  return new Set(
    getReachableRuntimeEnvironmentIds(pickRuntimeEnvironmentSyncState(state, statuses))
  )
}

function supportingHosts(
  state: AppState,
  statuses: RuntimeStatuses,
  capability: typeof WORKBENCH_CAPABILITY | typeof WORKBENCH_COMMIT_LINKS_CAPABILITY
): Set<string> {
  return new Set(
    state.runtimeEnvironments
      .filter(({ id }) =>
        lastVerifiedRuntimeStatus(statuses.get(id))?.capabilities?.includes(capability)
      )
      .map(({ id }) => id)
  )
}

const workbenchHostIds = (state: AppState, statuses: RuntimeStatuses) =>
  supportingHosts(state, statuses, WORKBENCH_CAPABILITY)
const reviewedLinkHostIds = (state: AppState, statuses: RuntimeStatuses) =>
  supportingHosts(state, statuses, WORKBENCH_COMMIT_LINKS_CAPABILITY)

export function useSkillHosts(): SkillHost[] {
  const t = useTranslate()
  const catalog = useAppStore(
    useShallow((state) => ({
      repos: state.repos,
      worktreesByRepo: selectWorktreesByRepo(state),
      detectedWorktreesByRepo: selectDetectedWorktreesByRepo(state),
      projectGroups: state.projectGroups,
      folderWorkspaces: selectFolderWorkspaces(state),
      runtimeEnvironments: state.runtimeEnvironments,
      sshTargetLabels: state.sshTargetLabels
    }))
  )
  const reachable = useAppStoreWithHostStatuses(reachableIds, shallow)
  const supported = useAppStoreWithHostStatuses(workbenchHostIds, shallow)
  const reviewedLinks = useAppStoreWithHostStatuses(reviewedLinkHostIds, shallow)
  return useMemo(() => {
    const webHost = getPairedWebClientEnvironmentId(catalog)
    const localId = webHost ? toRuntimeExecutionHostId(webHost) : 'local'
    const hosts = new Map<string, SkillHost>()
    if (!isPairedWebClientWindow()) {
      hosts.set('local', {
        id: 'local',
        label: translateLocalExecutionHostLabel(undefined, t),
        reachable: true,
        workbenchSupported: true,
        reviewedLinksSupported: true,
        workspaces: []
      })
    }
    catalog.runtimeEnvironments.forEach((environment) => {
      const id = toRuntimeExecutionHostId(environment.id)
      const sshTargetId = getManagedOrcadSshTargetId(environment)
      hosts.set(id, {
        id,
        label: (sshTargetId && catalog.sshTargetLabels.get(sshTargetId)) || environment.name,
        reachable: reachable.has(environment.id),
        workbenchSupported: supported.has(environment.id),
        reviewedLinksSupported: reviewedLinks.has(environment.id),
        pairingRevision: environment.pairingRevision ?? environment.createdAt,
        workspaces: []
      })
    })
    const add = (owner: ReturnType<typeof resolveRecordOwner>, workspace: SkillHostWorkspace) => {
      if (owner.kind !== 'resolved' || owner.owner.at !== 'local') {
        return
      }
      const host = hosts.get(
        owner.owner.endpoint.kind === 'self' ? localId : authorityKey(owner.owner)
      )
      host?.workspaces.push(workspace)
    }
    for (const rows of Object.values(selectWorktreesByRepo(catalog))) {
      for (const row of rows) {
        if (!row.isArchived) {
          add(resolveRecordOwner(catalog, row), {
            id: row.id,
            label: row.displayName,
            path: row.path,
            repoId: row.repoId
          })
        }
      }
    }
    for (const folder of selectFolderWorkspaces(catalog)) {
      if (folder.isArchived) {
        continue
      }
      const selection = resolveQualifiedIndexedFolderWorkspace(
        catalog,
        folder.id,
        folder.executionHostId ?? undefined
      )
      if (selection.kind !== 'selected') {
        continue
      }
      const id = folderWorkspaceKey(folder.id)
      add(resolveOwner(catalog, { workspaceId: id, hostId: selection.value.hostId }), {
        id,
        label: folder.name,
        path: folder.folderPath
      })
    }
    return [...hosts.values()]
  }, [catalog, reachable, supported, reviewedLinks, t])
}
