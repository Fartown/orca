import { createContext, useMemo, useSyncExternalStore } from 'react'
import { peerMailSenderParty } from '../../../shared/agent-mail-preview/peer-mail-sender'
import type { AgentMessageSender } from '../../../shared/agent-session/journal/agent-session-message-source'
import { parseExecutionHostId } from '../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { readCachedCrossHostIndex } from '@/components/native-chat/messages/agent-senders/use-cross-host-sender-bot'
import { useNativeChatTabOwnerWorktreeId } from '@/components/native-chat/pane/ownership/use-native-chat-tab-owner'
import {
  getReachableRuntimeEnvironmentIds,
  pickRuntimeEnvironmentSyncState
} from '@/hooks/ipc-events/runtime-events/runtime-environment-subscription-selection'
import { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
import { subscribeSharedBotHosts } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import {
  readAgentSender,
  type LocatedAgentSender
} from '@/runtime/native-chat/agent-senders/agent-sender-index'
import { executionHostIdForStructuredTarget } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useAppStore } from '@/store/index'
import {
  appRuntimeStatusSubscriptions,
  readRuntimeStatuses
} from '@/store/slices/runtime-status/views/runtime-status-owner'
import { selectRuntimeAwareSshStatus } from '@/store/slices/ssh/runtime-environment-ssh-selectors'
import type { AppState } from '@/store/types'

type TerminalMailOwner = { worktreeId: string; target: RuntimeClientTarget }
export const TerminalMailOwnerContext = createContext<TerminalMailOwner | null>(null)

// Terminal mail belongs to the tab's runtime even when direct SSH has no image-file route.
export function useTerminalMailOwner(tabId: string, environmentId: string | null) {
  const worktreeId = useNativeChatTabOwnerWorktreeId(tabId)
  return useMemo<TerminalMailOwner | null>(
    () =>
      worktreeId
        ? {
            worktreeId,
            target: environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }
          }
        : null,
    [worktreeId, environmentId]
  )
}

function directTerminal(sender: AgentMessageSender): boolean {
  return (
    sender.party.address.startsWith('term_') &&
    !sender.party.orcaSessionId &&
    sender.party.terminalHandle === sender.party.address
  )
}

/** Undefined leaves ordinary senders with their host. A peer miss must never query that host. */
export function resolvePeerMailSender(
  state: AppState,
  sender: AgentMessageSender,
  receiver: string | null
): LocatedAgentSender | null | undefined {
  if (!sender.peerMail && !sender.teammate) {
    if (receiver && directTerminal(sender)) {
      const row = readAgentSender(state, receiver, sender.party.address)
      if (row && !senderInContact(state, row)) {
        return null
      }
    }
    return undefined
  }
  const party = peerMailSenderParty(sender)
  if (!party || !receiver || (!sender.peerHostId && !party.terminalHandle)) {
    return null
  }
  const index = readCachedCrossHostIndex()
  let location: LocatedAgentSender | undefined
  if (sender.peerHostId) {
    const host = index.hostByInstallationId.get(sender.peerHostId)
    if (!host || host === receiver) {
      return null
    }
    const row = readAgentSender(state, host, party.address)
    if (!row || row.host !== host) {
      return null
    }
    location = row
  } else {
    // Older receipts lack an installation id. Only an unambiguous live UUID can place them.
    const name = sender.host?.trim().toLowerCase()
    const named = name ? (index.hostsByName.get(name) ?? []) : []
    if (named.length > 1 || named[0]?.excluded) {
      return null
    }
    for (const host of Object.keys(state.agentSenderPublicationsByHost)) {
      const row = readAgentSender(state, host, party.address)
      if (row === undefined) {
        continue
      }
      if (!row || location || row.host !== host || host === receiver) {
        return null
      }
      location = row
    }
    if (!location || (named[0] && named[0].hostId !== location.host)) {
      return null
    }
    if (location.host === 'local') {
      const localName = state.settings?.machineName?.trim().toLowerCase()
      if (localName && localName !== name) {
        return null
      }
    } else if (!named.length || state.settings?.machineName?.trim().toLowerCase() === name) {
      return null
    }
  }
  return senderInContact(state, location) ? location : null
}

function senderInContact(state: AppState, location: LocatedAgentSender): boolean {
  const host = parseExecutionHostId(location.host)
  if (!host || host.kind === 'ssh') {
    return false
  }
  const statuses = readRuntimeStatuses()
  const environmentId = host.kind === 'runtime' ? host.environmentId : null
  if (
    environmentId &&
    !getReachableRuntimeEnvironmentIds(pickRuntimeEnvironmentSyncState(state, statuses)).includes(
      environmentId
    )
  ) {
    return false
  }
  const execution = parseExecutionHostId(
    getResolvedExecutionHostIdForWorktree(state, location.worktreeId)
  )
  return (
    execution?.kind !== 'ssh' ||
    selectRuntimeAwareSshStatus(state, statuses, environmentId, execution.targetId) === 'connected'
  )
}

const noSubscription = () => () => {}

function subscribePeerMailSources(notify: () => void) {
  const stopHosts = subscribeSharedBotHosts(notify)
  const stopStatuses = appRuntimeStatusSubscriptions().subscribeStatuses(notify)
  const stopStore = useAppStore.subscribeKeys(
    [
      'ownLineageInstallationId',
      'runtimeEnvironments',
      'removedRuntimeEnvironmentIds',
      'agentSenderPublicationsByHost',
      'sshConnectionStates',
      'sshStateByEnvironment',
      'settings'
    ],
    notify
  )
  return () => {
    stopHosts()
    stopStatuses()
    stopStore()
  }
}

export function usePeerMailSender(
  sender: AgentMessageSender | undefined,
  ordinary: AgentMessageSender | undefined,
  target: RuntimeClientTarget | undefined
): AgentMessageSender | undefined {
  const peer = sender?.peerMail || sender?.teammate
  const watch = sender && (peer || directTerminal(sender))
  const read = () =>
    watch && target
      ? resolvePeerMailSender(
          useAppStore.getState(),
          sender,
          executionHostIdForStructuredTarget(target)
        ) !== null
      : !peer
  const enabled = useSyncExternalStore(
    watch ? subscribePeerMailSources : noSubscription,
    read,
    read
  )
  return enabled ? (peer ? sender : ordinary) : undefined
}
