import { useEffect, useMemo, useState, type MutableRefObject } from 'react'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { agentStateLabel } from '@/components/agent/status/AgentStateDot'
import { isAgentStatusState } from '../../../shared/agent-status/contracts/agent-status-types'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  PickerOptionButton,
  PickerStatus
} from '@/components/native-chat/composer/pickers/NativeChatPickerParts'
import { PickerGroupHeading } from '@/components/native-chat/NativeChatPickerGroupHeading'
import {
  mentionListResultSchema,
  type MentionCandidate
} from '../../../shared/workspace-session-mentions/contracts'
import type { MentionHost } from './mention-host'

const keyOf = (candidate: MentionCandidate) => `\0workspace-session:${candidate.recipientRef}`
const EMPTY: MentionCandidate[] = []
export type WorkspaceMenu = {
  candidates: MentionCandidate[]
  state: 'ready' | 'loading' | 'offline' | 'unsupported' | 'failed'
  duplicates: ReadonlySet<string>
}

export function useWorkspaceMenu(
  host: MentionHost | null,
  query: string | null
): WorkspaceMenu | undefined {
  const open = query !== null && host !== null
  const [listed, setListed] = useState<{
    host: MentionHost
    rows: MentionCandidate[]
    failed: boolean
  } | null>(null)
  useEffect(() => {
    if (!open || host?.state !== 'ready') {
      setListed(null)
      return
    }
    const refresh = { live: true, revision: 0 }
    const read = () => {
      refresh.revision += 1
      const attempt = refresh.revision
      void callRuntimeRpc(
        host.target,
        'workspaceMentions.list',
        { source: host.source },
        { wake: false, beforeSend: host.beforeSend }
      )
        .then((result) => mentionListResultSchema.parse(result))
        .then(
          ({ candidates }) => {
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
    const filter = query?.trim().toLocaleLowerCase() ?? ''
    const rank = (row: MentionCandidate) => {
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
      return [row.agent, row.sessionId, row.paneKey].some((value) =>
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
      state:
        host.state !== 'ready'
          ? host.state
          : listed?.host !== host
            ? 'loading'
            : listed.failed
              ? 'failed'
              : 'ready'
    }
  }, [host, listed, open, query, rows])
}

export function withWorkspaceMenu<T extends { files: readonly string[]; loading: boolean }>(
  files: T,
  workspaceMenu?: WorkspaceMenu
): T & { workspaceMenu?: WorkspaceMenu } {
  return workspaceMenu
    ? {
        ...files,
        workspaceMenu,
        files: [...workspaceMenu.candidates.map(keyOf), ...files.files],
        loading: files.loading || workspaceMenu.state === 'loading'
      }
    : files
}

export function workspaceMenuPick(menu: WorkspaceMenu | undefined, value: string) {
  return menu?.candidates.find((candidate) => keyOf(candidate) === value)
}

export function WorkspaceMenuGroup({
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
  const hint =
    menu.state === 'offline'
      ? t('workspaceMentions.offline', 'Session host is offline')
      : menu.state === 'unsupported'
        ? t('workspaceMentions.unsupported', 'Update the session host to mention sessions')
        : menu.state === 'failed'
          ? t('workspaceMentions.unavailable', 'Workspace sessions unavailable')
          : menu.state === 'loading'
            ? t('workspaceMentions.loading', 'Loading sessions…')
            : !menu.candidates.length
              ? t('workspaceMentions.empty', 'No matching sessions')
              : null
  return (
    <>
      <PickerGroupHeading kind="workspaceSessions" />
      {hint && <PickerStatus busy={menu.state === 'loading'}>{hint}</PickerStatus>}
      {menu.candidates.map((row, i) => (
        <PickerOptionButton
          key={row.recipientRef}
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
