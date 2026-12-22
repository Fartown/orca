import { getReachableRuntimeEnvironmentIds } from '@/hooks/ipc-events/runtime-events/runtime-environment-subscription-selection'
import { resolvePaneAgentSessionId } from '@/lib/agent-session/identity/pane-agent-session-id'
import { resolveOwner } from '@/lib/workspace/ownership/resolve-owner'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { useAgentStatusSelector } from '@/runtime/agent-status/use-agent-status'
import { structuredAgentSessionTargetForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  captureRuntimeTargetPairing,
  type RuntimeRpcTarget
} from '@/runtime/rpc/environment-revisions/runtime-target-pairing'
import {
  hostRouteForAuthority,
  runtimeTargetForOwnerEnvironment
} from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store'
import { shallow, useShallow } from '@/store/shallow'
import { useAppStoreFields, useAppStoreFieldsWhen } from '@/store/use-app-store-keys'
import {
  readRuntimeStatuses,
  type RuntimeStatuses
} from '@/store/slices/runtime-status/views/runtime-status-owner'
import { useRuntimeHostStatusSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { selectRuntimeAwareSshStatus } from '@/store/slices/ssh/runtime-environment-ssh-selectors'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import type { AppState } from '@/store/types'
import {
  formatOrcaSessionAddress,
  isOrcaSessionId,
  parseOrcaSessionAddress,
  type OrcaSessionId
} from '../../../shared/agent-session/identity/orca-session-address'
import { parseExecutionHostId } from '../../../shared/execution-host/execution-host'
import type {
  SessionNotesRequest,
  SessionNotesResult
} from '../../../shared/session-notes/contract'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { toHostSessionPaneKey } from '../../../shared/workspace-layout/terminal-surface-id'

export type NoteSource =
  | { tabId: string; sessionId: string }
  | { paneKey: string; sessionId: string }

type NoteLocationState = Parameters<typeof selectFrontTab>[0] &
  Pick<
    AppState,
    | (typeof workspaceOwnerKeys)[number]
    | 'terminalLayoutsByTabId'
    | 'paneForegroundAgentByPaneKey'
    | 'agentStatusByPaneKey'
    | 'sleepingAgentSessionsByPaneKey'
  >

function frontLocation(state: NoteLocationState) {
  const tab = selectFrontTab(state)
  if (!tab || (tab.contentType !== 'agent-session' && tab.contentType !== 'terminal')) {
    return null
  }
  const { worktreeId, executionHostId, entityId } = tab
  const owner = resolveOwner(state, { workspaceId: worktreeId, hostId: executionHostId })
  const route = owner.kind === 'resolved' ? hostRouteForAuthority(owner.owner) : null
  const target =
    tab.contentType === 'agent-session'
      ? structuredAgentSessionTargetForTab(state, tab)
      : route?.target
  if (!target) {
    return null
  }
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const host = parseExecutionHostId(route?.at)
  const sshId = host?.kind === 'ssh' ? host.targetId : null
  const location = { worktreeId, environmentId, sshId, tabId: tab.id }
  if (tab.contentType === 'agent-session') {
    return { ...location, paneKey: null, sessionId: entityId }
  }
  const layout = state.terminalLayoutsByTabId[entityId]
  const leafId = layout?.activeLeafId ?? (layout?.root?.type === 'leaf' ? layout.root.leafId : null)
  const paneKey = `${entityId}:${leafId}`
  if (!parsePaneKey(paneKey) || state.paneForegroundAgentByPaneKey[paneKey]?.shellForeground) {
    return null
  }
  const providerId = resolvePaneAgentSessionId(state, paneKey)
  const orcaId = state.agentStatusByPaneKey.get(paneKey)?.orcaSessionId
  return { ...location, paneKey, sessionId: null, providerId, orcaId }
}

export type NoteLocation = NonNullable<ReturnType<typeof frontLocation>>

const contactFields = [
  'sshConnectionStates',
  'sshStateByEnvironment',
  'runtimeEnvironments',
  'settings'
] as const

function inContact(
  state: Pick<AppState, (typeof contactFields)[number]>,
  statuses: RuntimeStatuses,
  { environmentId, sshId }: NoteLocation
): boolean {
  if (environmentId) {
    const { runtimeEnvironments, settings, sshStateByEnvironment } = state
    if (
      !getReachableRuntimeEnvironmentIds({
        runtimeEnvironments,
        settings,
        sshStateByEnvironment,
        runtimeStatusByEnvironmentId: statuses
      }).includes(environmentId)
    ) {
      return false
    }
  }
  return (
    !sshId || selectRuntimeAwareSshStatus(state, statuses, environmentId, sshId) === 'connected'
  )
}

export function useNoteLocation() {
  const location = useAppStoreFields(
    [
      ...workspaceOwnerKeys,
      'activeView',
      'activeWorkspaceKey',
      'activeGroupIdByWorktree',
      'groupsByWorktree',
      'unifiedTabsByWorktree',
      'terminalLayoutsByTabId',
      'paneForegroundAgentByPaneKey',
      'agentStatusByPaneKey',
      'sleepingAgentSessionsByPaneKey'
    ],
    useShallow(frontLocation)
  )
  const pane = location?.paneKey
  // The accepted status map also publishes pane changes without replacing its store entry.
  useAgentStatusSelector(pane, (entry) => entry?.providerSession?.id)
  useAgentStatusSelector(pane, (entry) => entry?.orcaSessionId)
  const id = location?.environmentId
  const entry = useRuntimeHostStatusSelector(id, (status) => status)
  const connected = useAppStoreFieldsWhen(
    Boolean(id || location?.sshId),
    contactFields,
    (state) => !location || inContact(state, new Map(id && entry ? [[id, entry]] : []), location),
    true
  )
  return connected ? location : ('offline' as const)
}

function currentLocation() {
  const state = useAppStore.getState()
  const location = frontLocation(state)
  return location && !inContact(state, readRuntimeStatuses(), location)
    ? ('offline' as const)
    : location
}

export function selectionLocation(source: NoteSource) {
  const location = currentLocation()
  if (!location || location === 'offline') {
    return null
  }
  if ('tabId' in source) {
    return source.tabId === location.tabId && source.sessionId === location.sessionId
      ? location
      : null
  }
  return source.paneKey === location.paneKey &&
    location.orcaId &&
    source.sessionId === location.providerId
    ? location
    : null
}

export type NoteSession = {
  sessionId: OrcaSessionId
  target: RuntimeRpcTarget
  isCurrent: () => boolean
  refresh?: () => void
}

export async function resolveNoteSession(location: NoteLocation): Promise<NoteSession | null> {
  const { environmentId, worktreeId, paneKey } = location
  const pairing = captureRuntimeTargetPairing(runtimeTargetForOwnerEnvironment(environmentId))
  const isCurrent = () => pairing.isCurrent() && shallow(currentLocation(), location)
  if (!isCurrent()) {
    return null
  }
  const { target } = pairing
  const sessionId = paneKey
    ? parseOrcaSessionAddress(
        (
          await callRuntimeRpc<{ orcaSessionId: string | null }>(target, 'terminal.agentId', {
            worktreeId,
            paneKey: toHostSessionPaneKey(paneKey)
          })
        ).orcaSessionId
      )
    : location.sessionId
  if (location.paneKey && location.orcaId && location.orcaId !== sessionId) {
    return null
  }
  return sessionId && isOrcaSessionId(sessionId) && isCurrent()
    ? { sessionId, target, isCurrent }
    : null
}

export async function runNotes(session: NoteSession, request: SessionNotesRequest) {
  if (!session.isCurrent() || request.sessionId !== session.sessionId) {
    throw new Error('Session changed')
  }
  const result = await callRuntimeRpc<SessionNotesResult>(session.target, 'sessionNotes.run', {
    ...request,
    sessionId: formatOrcaSessionAddress(session.sessionId)
  })
  if (request.op !== 'list' && request.op !== 'get') {
    session.refresh?.()
  }
  return result
}
