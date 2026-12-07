import { useState } from 'react'
import { runWhileBusy } from './session-recommendation/recommendation-busy-action'
import { toast } from 'sonner'
import { CornerDownRight, Unlink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { LocalTaskSessionLink } from '../../../../shared/local-tasks/local-task-link-types'
import type { LocalTask } from '../../../../shared/local-tasks/local-task-types'
import {
  chatSessionIds,
  recordLocalTaskSessionLink,
  terminalSessionIds
} from '@/local-tasks/local-task-session-recording'
import { unlinkLocalTaskSession } from '@/local-tasks/local-task-workspace-linking'
import {
  useLocalTasksDomain,
  selectLocalTasksPartition
} from '@/local-tasks/local-tasks-domain-store'
import { localTasksClient } from '@/local-tasks/local-tasks-runtime-client'
import { runLocalTaskWrite } from '@/local-tasks/local-task-writes'
import { useLocalTaskRowWriteReason } from '@/local-tasks/local-task-write-reason'
import type { LocalTaskSessionPane } from './LocalTaskSessionChip'
import { useLocalTaskPaneWorkspaceLink } from '@/local-tasks/local-task-pane-workspace-link'
import { localTaskSessionLinkChoices } from '@/local-tasks/local-task-session-link-choices'
import { orcaProjectIdsForWorktree } from '@/local-tasks/local-task-workspace-resolution'
import { localTaskIdEndpoint, localTaskOwnerId } from '@/local-tasks/local-task-endpoints'
import { useLocalTaskHostLabel } from './LocalTaskHostLabel'

function SessionTaskChoice({
  task,
  crossHost,
  nested,
  busy,
  onPick
}: {
  task: LocalTask
  crossHost: boolean
  nested: boolean
  busy: boolean
  onPick: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const reason = useLocalTaskRowWriteReason(task.id)
  const hostLabel = useLocalTaskHostLabel(localTaskIdEndpoint(task.id))
  const supported = useLocalTasksDomain(
    (state) =>
      !crossHost ||
      Boolean(selectLocalTasksPartition(state, localTaskIdEndpoint(task.id))?.installationId)
  )
  const unavailable =
    reason ??
    (!supported
      ? t(
          'localTasks.crossHost.updateRequired',
          'Update the task library’s Orca to link sessions across hosts.'
        )
      : null)
  return (
    <button
      type="button"
      disabled={unavailable !== null || busy}
      title={unavailable ?? undefined}
      onClick={onPick}
      className="flex w-full min-w-0 items-center gap-1.5 rounded px-1 py-1 text-left text-xs hover:bg-accent disabled:opacity-50"
    >
      {nested ? <CornerDownRight className="size-3 shrink-0 text-muted-foreground" /> : null}
      <span className="shrink-0 font-mono text-2xs text-muted-foreground">{task.ref}</span>
      <span className="min-w-0 flex-1 truncate text-foreground">{task.title}</span>
      {crossHost ? (
        <span className="shrink-0 text-2xs text-muted-foreground">{hostLabel}</span>
      ) : null}
    </button>
  )
}

/**
 * Offers tasks sharing this workspace and tasks on other hosts. Save the replacement before
 * removing a link in another library; an unconfirmed removal must not discard the new link.
 */
export function LocalTaskSessionLinkChooser({
  pane,
  replacing = null,
  onDone,
  onBack
}: {
  pane: LocalTaskSessionPane
  replacing?: LocalTaskSessionLink | null
  onDone: () => void
  onBack?: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const { hostId, link } = useLocalTaskPaneWorkspaceLink(pane.worktreeId)
  const agentType = useAppStore((state) => state.agentStatusByPaneKey.get(pane.paneKey)?.agentType)
  const projects = useLocalTasksDomain((state) => state.projects)
  const tasks = useLocalTasksDomain((state) => state.tasks)
  const links = useLocalTasksDomain((state) => state.links)
  const instanceId = useAppStore(
    (state) => state.getKnownWorktreeById(pane.worktreeId, hostId)?.instanceId
  )
  // Why a joined string: a fresh Set from the selector would re-render on every store change.
  const repoIds = useAppStore((state) => {
    const worktree = state.getKnownWorktreeById(pane.worktreeId, hostId)
    return worktree ? [...orcaProjectIdsForWorktree(state, worktree)].join('\n') : ''
  })
  const writeReason = useLocalTaskRowWriteReason(replacing?.id ?? null)
  const [busy, setBusy] = useState(false)
  const sessionRepos = new Set(repoIds.split('\n'))
  const relatedProjectIds = new Set(
    projects
      .filter((project) => project.repos.some((repo) => sessionRepos.has(repo)))
      .map((project) => project.id)
  )
  const choices = localTaskSessionLinkChoices(
    projects,
    tasks,
    links,
    { id: pane.worktreeId, hostId, ...(instanceId ? { instanceId } : {}) },
    relatedProjectIds
  ).filter(({ task }) => task.id !== replacing?.taskId)
  const tabId = parsePaneKey(pane.paneKey)?.tabId ?? null
  const pick = (task: LocalTask, crossHost: boolean): Promise<void> =>
    runWhileBusy(setBusy, true, false, async () => {
      const acrossLibraries =
        replacing !== null && localTaskIdEndpoint(replacing.id) !== localTaskIdEndpoint(task.id)
      const ids = pane.sessionId
        ? chatSessionIds(tabId, pane.sessionId)
        : tabId
          ? { ...terminalSessionIds(tabId), paneKey: pane.paneKey }
          : { surface: 'terminal' as const, paneKey: pane.paneKey }
      const recorded = await recordLocalTaskSessionLink(
        {
          taskId: task.id,
          hostId,
          worktreeId: pane.worktreeId,
          instanceId: instanceId ?? link?.instanceId ?? null,
          agent: isTuiAgent(agentType)
            ? agentType
            : replacing && isTuiAgent(replacing.agent)
              ? replacing.agent
              : null,
          linkedVia: 'manual',
          crossHost,
          ...(replacing && !acrossLibraries
            ? {
                replacingSessionLinkId: localTaskOwnerId(replacing.id)
              }
            : {})
        },
        ids
      )
      if (recorded) {
        if (
          replacing &&
          acrossLibraries &&
          !(await runLocalTaskWrite(() => localTasksClient.unlinkSession(replacing.id)))
        ) {
          toast.error(
            t(
              'localTasks.crossHost.previousLinkUnconfirmed',
              'Linked to the new task, but removing the previous link could not be confirmed. Check both tasks.'
            )
          )
          return
        }
        onDone()
      }
    })
  return (
    <div className="flex flex-col gap-1">
      <span className="px-1 text-2xs text-muted-foreground">
        {t('localTasks.links.linkSessionTo', 'Link this session to')}
      </span>
      {writeReason ? <p className="px-1 text-2xs text-muted-foreground">{writeReason}</p> : null}
      {choices.map(({ task, crossHost, inWorkspace }) => (
        <SessionTaskChoice
          key={task.id}
          task={task}
          crossHost={crossHost}
          nested={inWorkspace && task.id !== link?.taskId}
          busy={busy || writeReason !== null}
          onPick={() => void pick(task, crossHost)}
        />
      ))}
      {replacing ? (
        <div className="mt-1 flex gap-1.5 border-t border-border pt-2">
          {onBack ? (
            <Button size="xs" variant="ghost" onClick={onBack}>
              {t('localTasks.sessionChip.back', 'Back')}
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="ghost"
            className="ml-auto"
            disabled={writeReason !== null || busy}
            onClick={() => {
              onDone()
              void unlinkLocalTaskSession(replacing.id)
            }}
          >
            <Unlink className="size-3" />
            {t('localTasks.links.unlink', 'Unlink')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
