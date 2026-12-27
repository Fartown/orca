import { callPagedWorkbench } from '../../../shared/multihost-skills/workbench-transfer-client'
import { PAIRED_REQUEST_PARAMS_MAX_BYTES } from '../../../shared/remote-runtime/paired-request-budget'
import { lastVerifiedRuntimeStatus } from '../../../shared/remote-runtime/host-status/runtime-host-status'
import type {
  WorkbenchRequest,
  WorkbenchResults,
  WorkbenchScope
} from '../../../shared/multihost-skills/workbench-contract'
import {
  WORKBENCH_CAPABILITY,
  WORKBENCH_COMMIT_LINKS_CAPABILITY,
  WORKBENCH_TRANSFER_CAPABILITY,
  WORKBENCH_MANAGEMENT_CAPABILITY
} from '../../../shared/multihost-skills/workbench-capability'
import {
  isWorkbenchRead,
  type WorkbenchWireParams
} from '../../../shared/multihost-skills/workbench-rpc'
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
} from '../app-shell/ipc-events/runtime-events/runtime-environment-subscription-selection'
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
    const statuses = readRuntimeStatuses()
    const environment = state.runtimeEnvironments.find(({ id }) => id === route.environmentId)
    if (
      host.reachable &&
      environment &&
      (statuses.get(route.environmentId)?.connectionGeneration ?? 0) ===
        host.connectionGeneration &&
      (environment.pairingRevision ?? environment.createdAt) === host.pairingRevision &&
      getReachableRuntimeEnvironmentIds(pickRuntimeEnvironmentSyncState(state, statuses)).includes(
        route.environmentId
      )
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
  workspaceId?: string,
  admissionSignal?: AbortSignal
): Promise<WorkbenchResults[T['action']]> {
  const target = getReachableSkillTarget(host)
  checkWorkspace(host, request.scope, workspaceId)
  const reviewedCommit =
    request.action === 'commit' && request.skills.some((skill) => skill.links !== undefined)
  const management =
    (request.action === 'toggle' && request.expectedToken !== undefined) ||
    request.action === 'publish' ||
    request.action === 'setShared' ||
    request.action === 'setAgent' ||
    (request.action === 'apply' && (request.agent !== undefined || request.files.length > 512))
  if (
    !host.workbenchSupported ||
    (reviewedCommit && !host.reviewedLinksSupported) ||
    (management && !host.managementSupported)
  ) {
    throw new SkillHostUnsupportedError()
  }
  const read = isWorkbenchRead(request)
  const projectId = request.scope === 'project' ? workspaceId : undefined
  const remote = target.kind === 'environment'
  const paged =
    remote &&
    lastVerifiedRuntimeStatus(
      readRuntimeStatuses().get(target.environmentId)
    )?.capabilities?.includes(WORKBENCH_TRANSFER_CAPABILITY)
  const expectedWorkspacePath =
    projectId && host.managementSupported
      ? host.workspaces.find((w) => w.id === projectId)?.path
      : undefined
  const rpc = <R>(wire: WorkbenchWireParams): Promise<R> => {
    const params =
      expectedWorkspacePath && ('request' in wire || wire.transfer === 'begin')
        ? { ...wire, expectedWorkspacePath }
        : wire
    // A transport signal would open a per-read subscription instead of using shared control.
    const signal =
      'transfer' in params && params.transfer === 'release' ? undefined : admissionSignal
    signal?.throwIfAborted()
    getReachableSkillTarget(host)
    return callRuntimeRpc<R>(
      target,
      read ? 'skills.workbenchRead' : 'skills.workbenchWrite',
      params,
      {
        admissionSignal: signal,
        background: read,
        wake: false,
        timeoutMs: 90_000,
        expectedEnvironmentPairingRevision: host.pairingRevision,
        beforeSend: () => {
          signal?.throwIfAborted()
          getReachableSkillTarget(host)
        },
        paramsForStatus: (status) => {
          if (
            remote &&
            (!status?.capabilities?.includes(WORKBENCH_CAPABILITY) ||
              (paged && !status.capabilities.includes(WORKBENCH_TRANSFER_CAPABILITY)) ||
              (management && !status.capabilities.includes(WORKBENCH_MANAGEMENT_CAPABILITY)) ||
              (reviewedCommit && !status.capabilities.includes(WORKBENCH_COMMIT_LINKS_CAPABILITY)))
          ) {
            throw new SkillHostUnsupportedError()
          }
          return params
        }
      }
    )
  }
  try {
    if (paged) {
      return await callPagedWorkbench(request, projectId, rpc)
    }
    const params = { request, workspaceId: projectId }
    if (
      remote &&
      request.action === 'apply' &&
      (request.files.reduce((sum, file) => sum + file.content.length, 0) >
        PAIRED_REQUEST_PARAMS_MAX_BYTES ||
        new TextEncoder().encode(JSON.stringify(params)).length > PAIRED_REQUEST_PARAMS_MAX_BYTES)
    ) {
      throw new SkillHostUnsupportedError()
    }
    return await rpc<WorkbenchResults[T['action']]>(params)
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
  workspaceId?: string,
  admissionSignal?: AbortSignal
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
        admissionSignal,
        timeoutMs: 30_000,
        background: true,
        wake: false,
        expectedEnvironmentPairingRevision: host.pairingRevision,
        beforeSend: () => {
          admissionSignal?.throwIfAborted()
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
