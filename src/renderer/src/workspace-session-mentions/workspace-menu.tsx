import { useEffect, useMemo, useState, useSyncExternalStore, type MutableRefObject } from 'react'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { agentStateLabel } from '@/components/agent/status/AgentStateDot'
import { isAgentStatusState } from '../../../shared/agent-status/contracts/agent-status-types'
import { useTranslate } from '@/i18n/use-translate'
import {
  hasLegacyRelayBridgedPane,
  onLegacyRelayBridgedPanesChanged
} from '@/components/terminal-pane/pty-transport/legacy-relay/legacy-relay-bridge-panes'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  PickerListbox,
  PickerOptionButton,
  PickerStatus
} from '@/components/native-chat/composer/pickers/NativeChatPickerParts'
import { PickerGroupHeading } from '@/components/native-chat/NativeChatPickerGroupHeading'
import {
  SESSION_CANDIDATES_METHOD,
  sessionCandidates,
  type SessionCandidate
} from '../../../shared/workspace-session-mentions/session-candidates'
import type { MentionHost } from './mention-host'
import { onWorkspaceMentionChange } from './mention-events'

const keyOf = (candidate: SessionCandidate) => `\0workspace-session:${candidate.paneKey}`
const EMPTY: SessionCandidate[] = []
export type WorkspaceMenu = {
  candidates: SessionCandidate[]
  state: MentionHost['state']
  hasLegacyPeers: boolean
  duplicates: ReadonlySet<string>
}

export function useWorkspaceMenu(
  host: MentionHost | null,
  query: string | null
): WorkspaceMenu | undefined {
  const open = query !== null && host !== null
  const workspaceTabs = useAppStoreKey('tabsByWorktree', (tabs) =>
    open && host ? tabs[host.source.worktreeId] : undefined
  )
  const hasLegacyPeers = useSyncExternalStore(
    onLegacyRelayBridgedPanesChanged,
    () => workspaceTabs?.some((tab) => hasLegacyRelayBridgedPane(tab.id)) ?? false
  )
  const [listed, setListed] = useState<{
    host: MentionHost
    rows: SessionCandidate[]
    failed: boolean
  } | null>(null)
  useEffect(() => {
    if (!open || host?.state !== 'ready') {
      setListed(null)
      return
    }
    const refresh = { live: true, revision: 0 }
    const read = () => {
      setListed(null)
      refresh.revision += 1
      const attempt = refresh.revision
      void callRuntimeRpc(
        host.target,
        SESSION_CANDIDATES_METHOD,
        { worktreeId: host.source.worktreeId },
        { wake: false, beforeSend: host.beforeSend }
      )
        .then((result) => sessionCandidates(result, host.source))
        .then(
          (candidates) => {
            if (refresh.live && refresh.revision === attempt) {
              setListed({ host, rows: candidates, failed: false })
            }
          },
          () => {
            if (refresh.live && refresh.revision === attempt) {
              setListed({ host, rows: [], failed: true })
            }
          }
        )
    }
    read()
    const workspaceId = host.source.worktreeId
    const stopCatalog = onWorkspaceMentionChange(
      host.target.kind === 'environment' ? host.target.environmentId : null,
      workspaceId,
      read,
      'directory'
    )
    const unsub = useAppStore.subscribe((next, prev) => {
      if (
        next.tabsByWorktree[workspaceId] !== prev.tabsByWorktree[workspaceId] ||
        next.unifiedTabsByWorktree[workspaceId] !== prev.unifiedTabsByWorktree[workspaceId]
      ) {
        read()
      }
    })
    return () => {
      refresh.live = false
      stopCatalog()
      unsub()
    }
  }, [open, host])
  const rows = listed?.host === host ? (listed?.rows ?? EMPTY) : EMPTY
  return useMemo(() => {
    if (!open || !host) {
      return undefined
    }
    const seen = new Set<string>()
    const duplicates = new Set<string>()
    for (const row of rows) {
      if (seen.has(row.title)) {
        duplicates.add(row.title)
      }
      seen.add(row.title)
    }
    const filter = query?.toLocaleLowerCase() ?? ''
    const titleOnly = /\s/.test(filter)
    const rank = (row: SessionCandidate) => {
      const title = row.title.toLocaleLowerCase()
      if (title === filter) {
        return 0
      }
      if (title.startsWith(filter)) {
        return 1
      }
      if (title.includes(filter)) {
        return 2
      }
      return !titleOnly &&
        [row.agent, row.sessionId, row.paneKey].some((value) =>
          value.toLocaleLowerCase().includes(filter)
        )
        ? 3
        : 4
    }
    return {
      candidates: rows
        .filter((row) => rank(row) < 4)
        .sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt),
      duplicates,
      hasLegacyPeers,
      state:
        host.state !== 'ready'
          ? host.state
          : listed?.host !== host
            ? 'loading'
            : listed.failed
              ? 'failed'
              : 'ready'
    }
  }, [host, listed, open, query, rows, hasLegacyPeers])
}

export function workspaceMenuOptions(menu: WorkspaceMenu) {
  return {
    workspaceMenu: menu,
    files: menu.candidates.map(keyOf),
    loading: menu.state === 'loading',
    failed: menu.state === 'failed'
  }
}

export function workspaceMenuPick(menu: WorkspaceMenu | undefined, value: string) {
  return menu?.candidates.find((candidate) => keyOf(candidate) === value)
}

export function WorkspaceMenuListbox(props: Parameters<typeof WorkspaceMenuGroup>[0]) {
  return (
    <PickerListbox id={props.listboxId}>
      <WorkspaceMenuGroup {...props} />
    </PickerListbox>
  )
}

function WorkspaceMenuGroup({
  menu,
  listboxId,
  activeIndex,
  activeItemRef,
  onChoose,
  onHover
}: {
  menu: WorkspaceMenu
  listboxId: string
  activeIndex: number
  activeItemRef: MutableRefObject<HTMLButtonElement | null>
  onChoose: (value: string) => void
  onHover?: (index: number) => void
}) {
  const t = useTranslate()
  const legacyHint =
    menu.state === 'legacy' || (menu.state === 'ready' && menu.hasLegacyPeers)
      ? t(
          'workspaceMentions.legacy',
          'You can keep using the older SSH terminal. To mention a session with #, open a chat managed by the current runtime in this workspace.'
        )
      : null
  const hint =
    menu.state === 'legacy'
      ? null
      : menu.state === 'offline'
        ? t('workspaceMentions.offline', 'Session host is offline')
        : menu.state === 'unsupported'
          ? t('workspaceMentions.unsupported', 'Update the session host to mention sessions')
          : menu.state === 'failed'
            ? t('workspaceMentions.unavailable', 'Workspace sessions unavailable')
            : menu.state === 'loading'
              ? t('workspaceMentions.loading', 'Loading sessions…')
              : !menu.candidates.length && !legacyHint
                ? t('workspaceMentions.empty', 'No matching sessions')
                : null
  return (
    <>
      <PickerGroupHeading kind="workspaceSessions" />
      {legacyHint && <PickerStatus>{legacyHint}</PickerStatus>}
      {hint && <PickerStatus busy={menu.state === 'loading'}>{hint}</PickerStatus>}
      {menu.candidates.map((row, i) => (
        <PickerOptionButton
          key={row.paneKey}
          id={`${listboxId}-option-${i}`}
          selected={activeIndex === i}
          activeItemRef={activeItemRef}
          onChoose={() => onChoose(keyOf(row))}
          onHover={onHover && (() => onHover(i))}
          title={
            menu.duplicates.has(row.title)
              ? `${row.title} · ${row.sessionId || row.paneKey}`
              : row.title
          }
        >
          <AgentTypeIcon agentType={row.agent} size={14} className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">{row.title}</span>
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            {[
              row.agent,
              isAgentStatusState(row.state) ? agentStateLabel(row.state, t) : row.state,
              menu.duplicates.has(row.title) ? row.sessionId || row.paneKey : null
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </PickerOptionButton>
      ))}
    </>
  )
}
