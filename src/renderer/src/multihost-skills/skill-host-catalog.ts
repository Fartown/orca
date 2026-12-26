import { useMemo } from 'react'
import { shallow } from '../store/shallow'
import { useAppStoreFieldsWhen } from '../store/use-app-store-keys'
import { reconcileCatalogRows } from '../../../shared/collections/catalog-row-reconcile'
import type { WorkbenchScope } from '../../../shared/multihost-skills/workbench-contract'
import { useTranslate } from '../i18n/use-translate'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '../store/workspaces/catalog/workspace-record-fields'
import { resolveQualifiedIndexedFolderWorkspace } from '../store/folder-workspaces/folder-workspace-record-index'
import { useAppStateValueWithHostStatuses } from '../store/slices/runtime-status/views/use-runtime-status-view'
import {
  pickRuntimeEnvironmentSyncState,
  getReachableRuntimeEnvironmentIds
} from '../app-shell/ipc-events/runtime-events/runtime-environment-subscription-selection'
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
  WORKBENCH_COMMIT_LINKS_CAPABILITY,
  WORKBENCH_MANAGEMENT_CAPABILITY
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
  managementSupported?: boolean
  workspaces: SkillHostWorkspace[]
  pairingRevision?: number
  connectionGeneration?: number
}

type HostFacts = Omit<SkillHost, 'workspaces'>

function selectHostFacts(state: AppState, statuses: RuntimeStatuses): HostFacts[] {
  const reachable = new Set(
    getReachableRuntimeEnvironmentIds(pickRuntimeEnvironmentSyncState(state, statuses))
  )
  return state.runtimeEnvironments.map((environment) => {
    const entry = statuses.get(environment.id)
    const capabilities = lastVerifiedRuntimeStatus(entry)?.capabilities
    const sshTargetId = getManagedOrcadSshTargetId(environment)
    return {
      id: toRuntimeExecutionHostId(environment.id),
      label: (sshTargetId && state.sshTargetLabels.get(sshTargetId)) || environment.name,
      reachable: reachable.has(environment.id),
      workbenchSupported: !!capabilities?.includes(WORKBENCH_CAPABILITY),
      reviewedLinksSupported: !!capabilities?.includes(WORKBENCH_COMMIT_LINKS_CAPABILITY),
      managementSupported: !!capabilities?.includes(WORKBENCH_MANAGEMENT_CAPABILITY),
      pairingRevision: environment.pairingRevision ?? environment.createdAt,
      connectionGeneration: entry?.connectionGeneration ?? 0
    }
  })
}

function sameHostFacts(before: HostFacts[], after: HostFacts[]) {
  return before.length === after.length && before.every((host, i) => shallow(host, after[i]))
}

function createHostReconciler() {
  let rows: readonly SkillHost[] = []
  return (hosts: Map<string, SkillHost>) => {
    rows = reconcileCatalogRows(rows, [...hosts.values()], (host) => host.id)
    return rows
  }
}

export function useSkillHosts(scope: WorkbenchScope): readonly SkillHost[] {
  const t = useTranslate()
  const catalog = useAppStoreFieldsWhen(
    scope === 'project',
    [
      'repos',
      'worktreesByRepo',
      'detectedWorktreesByRepo',
      'projectGroups',
      'folderWorkspaces',
      'runtimeEnvironments'
    ],
    (state) => state,
    null
  )
  const remote = useAppStateValueWithHostStatuses(selectHostFacts, sameHostFacts)
  const reconcile = useMemo(() => createHostReconciler(), [])
  return useMemo(() => {
    const hosts = new Map<string, SkillHost>()
    if (!isPairedWebClientWindow()) {
      hosts.set('local', {
        id: 'local',
        label: translateLocalExecutionHostLabel(undefined, t),
        reachable: true,
        workbenchSupported: true,
        reviewedLinksSupported: true,
        managementSupported: true,
        workspaces: []
      })
    }
    for (const host of remote) {
      hosts.set(host.id, { ...host, workspaces: [] })
    }
    if (!catalog) {
      return reconcile(hosts)
    }
    const webHost = getPairedWebClientEnvironmentId(catalog)
    const localId = webHost ? toRuntimeExecutionHostId(webHost) : 'local'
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
    return reconcile(hosts)
  }, [catalog, remote, reconcile, t])
}
