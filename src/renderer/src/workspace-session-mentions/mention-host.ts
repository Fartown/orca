import { useMemo, useSyncExternalStore } from 'react'
import {
  getRuntimeEnvironmentRevision,
  onRuntimeEnvironmentRevisionsPublished
} from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import {
  isLegacyRelayBridgedTab,
  onLegacyRelayBridgedPanesChanged
} from '@/components/terminal-pane/pty-transport/legacy-relay/legacy-relay-bridge-panes'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { useMentionView } from './use-mention-view'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import {
  readRuntimeStatuses,
  type RuntimeStatuses
} from '@/store/slices/runtime-status/views/runtime-status-owner'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-app-store-with-host-statuses'
import { selectRuntimeAwareSshStatus } from '@/store/slices/ssh/runtime-environment-ssh-selectors'
import {
  getReachableRuntimeEnvironmentIds,
  pickRuntimeEnvironmentSyncState
} from '@/hooks/ipc-events/runtime-events/runtime-environment-subscription-selection'
import { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
import { createNativeChatTabOwnerSelector } from '@/components/native-chat/pane/ownership/native-chat-tab-owner'
import { parseExecutionHostId } from '../../../shared/execution-host/execution-host'
import { lastVerifiedRuntimeStatus } from '../../../shared/remote-runtime/host-status/runtime-host-status'
import { toHostSessionPaneKey } from '../../../shared/workspace-layout/terminal-surface-id'
import {
  structuredAgentSessionPaneKey,
  structuredAgentSessionTabId
} from '../../../shared/agent-session/view/structured-agent-session-projection'
import {
  WORKSPACE_SESSION_MENTIONS_CAPABILITY,
  type MentionSource
} from '../../../shared/workspace-session-mentions/contracts'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type MentionChat = {
  visible: boolean
  environmentId: string | null
  sessionId?: string
  terminal?: string
  worktreeId?: string
  structured?: boolean
}

export type MentionHost = {
  target: RuntimeClientTarget
  source: MentionSource & { viewId?: string }
  state: 'ready' | 'legacy' | 'offline' | 'unsupported' | 'loading' | 'failed'
  beforeSend: () => void
}

function mentionHostState(
  s: AppState,
  statuses: RuntimeStatuses,
  worktreeId: string | null | undefined,
  hostId: ReturnType<typeof getResolvedExecutionHostIdForWorktree>,
  environmentId: string | null
): MentionHost['state'] {
  if (!worktreeId) {
    return 'offline'
  }
  if (
    environmentId &&
    !getReachableRuntimeEnvironmentIds(pickRuntimeEnvironmentSyncState(s, statuses)).includes(
      environmentId
    )
  ) {
    return 'offline'
  }
  const host = parseExecutionHostId(hostId)
  if (!host && !environmentId) {
    return 'offline'
  }
  if (host?.kind === 'runtime' && host.environmentId !== environmentId) {
    return 'offline'
  }
  if (
    host?.kind === 'ssh' &&
    selectRuntimeAwareSshStatus(s, statuses, environmentId, host.targetId) !== 'connected'
  ) {
    return 'offline'
  }
  if (
    environmentId &&
    !lastVerifiedRuntimeStatus(statuses.get(environmentId))?.capabilities?.includes(
      WORKSPACE_SESSION_MENTIONS_CAPABILITY
    )
  ) {
    return 'unsupported'
  }
  return 'ready'
}

export function useWorkspaceMentionHost(
  chat: MentionChat | undefined,
  tabId: string,
  paneKey: string
): MentionHost | null {
  const tabOwner = useMemo(() => createNativeChatTabOwnerSelector(tabId), [tabId])
  const worktreeId = useAppStore((s) => (chat?.visible ? (chat.worktreeId ?? tabOwner(s)) : null))
  const environmentId = chat?.environmentId ?? null
  const pairingRevision = useSyncExternalStore(onRuntimeEnvironmentRevisionsPublished, () =>
    environmentId ? getRuntimeEnvironmentRevision(environmentId) : undefined
  )
  const hostId = useAppStore((s) =>
    worktreeId ? getResolvedExecutionHostIdForWorktree(s, worktreeId) : null
  )
  const contact = useAppStoreWithHostStatuses((s, statuses) =>
    mentionHostState(s, statuses, worktreeId, hostId, environmentId)
  )
  const leaf = parsePaneKey(paneKey)?.leafId
  const sourceIsLegacy = () =>
    !!(chat?.visible && !chat.structured && leaf && isLegacyRelayBridgedTab(tabId, leaf))
  const legacy = useSyncExternalStore(onLegacyRelayBridgedPanesChanged, sourceIsLegacy)
  const state = legacy ? 'legacy' : contact
  const sessionId = chat?.sessionId
  const terminal = chat?.terminal
  const visible = chat?.visible
  const structured = chat?.structured
  const host = useMemo<MentionHost | null>(
    () =>
      visible && worktreeId
        ? {
            target: environmentId ? { kind: 'environment', environmentId } : { kind: 'local' },
            source: {
              worktreeId,
              paneKey:
                structured && sessionId
                  ? structuredAgentSessionPaneKey(structuredAgentSessionTabId(sessionId), sessionId)
                  : toHostSessionPaneKey(paneKey),
              sessionId,
              terminal
            },
            state,
            beforeSend() {
              const latest = useAppStore.getState()
              const latestHostId = getResolvedExecutionHostIdForWorktree(latest, worktreeId)
              if (
                (!structured && leaf && isLegacyRelayBridgedTab(tabId, leaf)) ||
                latestHostId !== hostId ||
                (environmentId &&
                  getRuntimeEnvironmentRevision(environmentId) !== pairingRevision) ||
                mentionHostState(
                  latest,
                  readRuntimeStatuses(),
                  worktreeId,
                  latestHostId,
                  environmentId
                ) !== 'ready'
              ) {
                throw new Error('workspace_mention_host_offline')
              }
            }
          }
        : null,
    [
      visible,
      tabId,
      leaf,
      worktreeId,
      environmentId,
      structured,
      paneKey,
      sessionId,
      terminal,
      state,
      hostId,
      pairingRevision
    ]
  )
  return useMentionView(host)
}
