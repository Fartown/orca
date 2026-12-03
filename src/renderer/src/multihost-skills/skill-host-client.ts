import type {
  WorkbenchRequest,
  WorkbenchResults,
  WorkbenchScope
} from '../../../shared/multihost-skills/workbench-contract'
import { WORKBENCH_CAPABILITY } from '../../../shared/multihost-skills/workbench-capability'
import { isWorkbenchRead } from '../../../shared/multihost-skills/workbench-rpc'
import { parseExecutionHostId } from '../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { hasRuntimeRpcErrorCode } from '../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import type { SkillDiscoveryResult } from '../../../shared/skills/discovery/skills'
import { SKILL_DISCOVER_WORKSPACE_CAPABILITY } from '../../../shared/skills/capabilities/skill-install-capability'
import { callRuntimeRpc } from '../runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '../store'
import { readRuntimeStatuses } from '../store/slices/runtime-status/views/runtime-status-owner'
import {
  getReachableRuntimeEnvironmentIds,
  pickRuntimeEnvironmentSyncState
} from '../hooks/ipc-events/runtime-events/runtime-environment-subscription-selection'
import { isPairedWebClientWindow } from '../app-shell/chrome/desktop-window-chrome'
import type { SkillHost } from './skill-host-catalog'

export { useSkillHosts, type SkillHost, type SkillHostWorkspace } from './skill-host-catalog'

export class SkillHostUnsupportedError extends Error {
  constructor() {
    super('Update Orca on this host to use the Skills workbench.')
    this.name = 'SkillHostUnsupportedError'
  }
}

export function getReachableSkillTarget(host: SkillHost): RuntimeClientTarget {
  const route = parseExecutionHostId(host.id)
  if (route?.kind === 'local' && !isPairedWebClientWindow()) {
    return { kind: 'local' }
  }
  if (route?.kind === 'runtime') {
    const state = useAppStore.getState()
    const environment = state.runtimeEnvironments.find(({ id }) => id === route.environmentId)
    if (
      environment &&
      (environment.pairingRevision ?? environment.createdAt) === host.pairingRevision &&
      getReachableRuntimeEnvironmentIds(
        pickRuntimeEnvironmentSyncState(state, readRuntimeStatuses())
      ).includes(route.environmentId)
    ) {
      return { kind: 'environment', environmentId: route.environmentId }
    }
  }
  throw new Error('The selected Skills host is offline or its pairing has changed.')
}

function checkWorkspace(host: SkillHost, scope: WorkbenchScope, workspaceId?: string) {
  if (
    scope === 'project' &&
    (!workspaceId || !host.workspaces.some(({ id }) => id === workspaceId))
  ) {
    throw new Error('Select a workspace on this Skills host.')
  }
}

export async function callSkillHost<T extends WorkbenchRequest>(
  host: SkillHost,
  request: T,
  workspaceId?: string
): Promise<WorkbenchResults[T['action']]> {
  const target = getReachableSkillTarget(host)
  checkWorkspace(host, request.scope, workspaceId)
  if (!host.workbenchSupported) {
    throw new SkillHostUnsupportedError()
  }
  const read = isWorkbenchRead(request)
  const params = { request, workspaceId: request.scope === 'project' ? workspaceId : undefined }
  try {
    return await callRuntimeRpc<WorkbenchResults[T['action']]>(
      target,
      read ? 'skills.workbenchRead' : 'skills.workbenchWrite',
      params,
      {
        background: read,
        wake: false,
        timeoutMs: 90_000,
        expectedEnvironmentPairingRevision: host.pairingRevision,
        beforeSend: () => {
          getReachableSkillTarget(host)
        },
        paramsForStatus: (status) => {
          if (
            target.kind === 'environment' &&
            !status?.capabilities?.includes(WORKBENCH_CAPABILITY)
          ) {
            throw new SkillHostUnsupportedError()
          }
          return params
        }
      }
    )
  } catch (error) {
    if (hasRuntimeRpcErrorCode(error, 'method_not_found')) {
      throw new SkillHostUnsupportedError()
    }
    throw error
  }
}

export async function listLegacySkillHost(
  host: SkillHost,
  scope: WorkbenchScope,
  workspaceId?: string
) {
  const target = getReachableSkillTarget(host)
  checkWorkspace(host, scope, workspaceId)
  const sourceKind = scope === 'project' ? 'repo' : 'home'
  try {
    const result = await callRuntimeRpc<SkillDiscoveryResult>(
      target,
      'skills.discover',
      undefined,
      {
        timeoutMs: 30_000,
        background: true,
        wake: false,
        expectedEnvironmentPairingRevision: host.pairingRevision,
        beforeSend: () => {
          getReachableSkillTarget(host)
        },
        paramsForStatus: (status) => {
          if (
            scope === 'project' &&
            target.kind === 'environment' &&
            !status?.capabilities?.includes(SKILL_DISCOVER_WORKSPACE_CAPABILITY)
          ) {
            throw new SkillHostUnsupportedError()
          }
          return {
            sourceKinds: [sourceKind],
            worktreeId: scope === 'project' ? workspaceId : undefined
          }
        }
      }
    )
    return result.skills
      .filter((skill) => skill.sourceKind === sourceKind)
      .map(({ name, description, directoryPath, providers }) => ({
        name,
        description,
        directoryPath,
        providers
      }))
  } catch (error) {
    if (hasRuntimeRpcErrorCode(error, 'method_not_found')) {
      throw new SkillHostUnsupportedError()
    }
    throw error
  }
}
