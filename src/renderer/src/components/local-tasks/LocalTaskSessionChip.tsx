import { lazy, Suspense, useState } from 'react'
import { ChevronDown, Link2, PanelLeftClose, Sparkles } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import type {
  LocalTaskLinks,
  LocalTaskSessionLink
} from '../../../../shared/local-tasks/local-task-link-types'
import { useLocalTasksDomain } from '@/local-tasks/local-tasks-domain-store'
import { openLocalTaskPage } from '@/local-tasks/local-task-navigation'
import {
  localTaskSessionPanelStore,
  useLocalTaskSessionPanel
} from '@/local-tasks/local-task-session-panel-store'
import { useAppStore } from '@/store'
import { chatPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import { LocalTaskToolbarTrigger } from './LocalTaskToolbarTrigger'
import { LocalTaskStatusIcon } from './LocalTaskIcons'
import { useLocalTaskPaneWorkspaceLink } from '@/local-tasks/local-task-pane-workspace-link'
import { resolveLocalTaskSessionPaneKey } from '@/local-tasks/local-task-session-panel-portal'
import { localTaskSessionLinkChoices } from '@/local-tasks/local-task-session-link-choices'
import { getExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { LocalTaskRecommendationChip } from './session-recommendation/LocalTaskRecommendationChip'
import { useSessionRecommendation } from './session-recommendation/use-session-recommendation'
import { useFollowSessionLibrary } from './session-recommendation/use-follow-session-library'

// Why lazy: every terminal header mounts the chip; the card and its task summary load on hover.
const loadChipCard = () => import('./LocalTaskSessionChipCard')
const LocalTaskSessionChipCard = lazy(() =>
  loadChipCard().then((module) => ({ default: module.LocalTaskSessionChipCard }))
)

export type LocalTaskSessionPane = {
  worktreeId: string
  paneKey: string
  /** Set for a structured chat; its pane key is derived from tab and session. */
  sessionId?: string
  hostId?: string
}

/** The linked session a pane shows: by pane key, by tab before the key was known, or by chat id. */
export function findLocalTaskSessionForPane(
  links: LocalTaskLinks,
  pane: LocalTaskSessionPane
): LocalTaskSessionLink | null {
  const tabId = parsePaneKey(pane.paneKey)?.tabId ?? null
  const candidates = links.sessions.filter(
    (session) =>
      session.worktreeId === pane.worktreeId && (!pane.hostId || session.hostId === pane.hostId)
  )
  return (
    candidates.find((session) => session.paneKey === pane.paneKey) ??
    candidates.find(
      (session) =>
        session.paneKey === null &&
        ((tabId !== null && session.tabId === tabId) ||
          (pane.sessionId !== undefined && session.sessionId === pane.sessionId))
    ) ??
    null
  )
}

/**
 * The task chip in a session's header (REQ-016): status, title and ref of the task the session
 * belongs to; otherwise 关联到任务… on a session whose workspace belongs to a task. Reads nothing
 * else while no library holds a link, so headers stay untouched until tasks are in use.
 */
type LocalTaskSessionChipProps = {
  pane: LocalTaskSessionPane
  /** A chromeless pane header floats over terminal text, so the chip takes less of it. */
  compact?: boolean
  iconOnly?: boolean
  className?: string
}

/** A pane whose workspace is not known yet (a chat before its tab settles) shows no chip. */
export function LocalTaskSessionChip({
  pane,
  ...props
}: Omit<LocalTaskSessionChipProps, 'pane'> & {
  pane: Omit<LocalTaskSessionPane, 'worktreeId'> & { worktreeId: string | null }
}): React.JSX.Element | null {
  const { worktreeId } = pane
  return worktreeId ? <SessionChip {...props} pane={{ ...pane, worktreeId }} /> : null
}

export function LocalTaskChatAction({
  worktreeId,
  sessionId
}: {
  worktreeId: string
  sessionId: string
}) {
  return (
    <LocalTaskSessionChip
      pane={{ worktreeId, paneKey: chatPaneKey(sessionId), sessionId }}
      iconOnly
    />
  )
}

function SessionChip(props: LocalTaskSessionChipProps): React.JSX.Element | null {
  const hostId = useAppStore((state) => getExecutionHostIdForWorktree(state, props.pane.worktreeId))
  useFollowSessionLibrary(hostId)
  const anyLinked = useLocalTasksDomain(
    (state) =>
      state.tasks.length > 0 ||
      state.links.sessions.length > 0 ||
      state.partitions.some((partition) => partition.recommendations.length > 0)
  )
  return anyLinked ? <LinkedSessionChip {...props} /> : null
}

function LinkedSessionChip({
  pane,
  compact = false,
  iconOnly = false,
  className
}: LocalTaskSessionChipProps): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const hostId = useAppStore((state) => getExecutionHostIdForWorktree(state, pane.worktreeId))
  const session = useLocalTasksDomain((state) =>
    findLocalTaskSessionForPane(state.links, { ...pane, hostId })
  )
  const task = useLocalTasksDomain((state) =>
    session ? state.tasks.find((candidate) => candidate.id === session.taskId) : undefined
  )
  const status = useLocalTasksDomain((state) =>
    task
      ? state.projects
          .find((project) => project.id === task.projectId)
          ?.statuses.find((candidate) => candidate.id === task.statusId)
      : undefined
  )
  const recommendation = useSessionRecommendation({ ...pane, hostId })
  const workspaceLinked = useLocalTaskPaneWorkspaceLink(pane.worktreeId).link !== null
  // Why only these: other tasks of the library are offered once the chip shows, not a reason to.
  const hasChoices = useLocalTasksDomain((state) =>
    localTaskSessionLinkChoices(state.projects, state.tasks, state.links, {
      id: pane.worktreeId,
      hostId
    }).some((choice) => choice.inWorkspace || choice.crossHost)
  )
  const panelOpen = useLocalTaskSessionPanel(
    (state) => state.mode !== 'closed' && session !== null && state.sessionLinkId === session.id
  )
  const previewingPane = useAppStore((state) => {
    if (
      state.activeView !== 'tasks' ||
      !panelOpen ||
      !session ||
      session.worktreeId !== pane.worktreeId
    ) {
      return false
    }
    if (session.surface === 'chat') {
      return pane.sessionId !== undefined && pane.sessionId === session.sessionId
    }
    const tabId = session.paneKey ? parsePaneKey(session.paneKey)?.tabId : session.tabId
    return (
      pane.paneKey ===
      resolveLocalTaskSessionPaneKey(
        session,
        tabId ? state.terminalLayoutsByTabId[tabId] : undefined
      )
    )
  })
  if (previewingPane) {
    return null
  }
  if (!session && recommendation?.row && recommendation.shown) {
    return (
      <LocalTaskRecommendationChip
        recommendation={recommendation}
        row={recommendation.row}
        compact={compact}
        iconOnly={iconOnly}
        className={className}
      />
    )
  }
  if (!task && !workspaceLinked && !hasChoices) {
    return null
  }
  const suggested = Boolean(task && recommendation?.row?.suggestion)
  const label = task
    ? `${task.title} · ${task.ref}`
    : t('localTasks.links.menuLink', 'Link to task…')
  const backToPanel =
    task && session ? (
      // Why: REQ-028 — a session shown full size goes back to its task with the panel wide.
      <button
        type="button"
        title={t(
          'localTasks.sessionChip.backToPanelHint',
          'Back to the overview, with this session in the wide panel on the left'
        )}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          openLocalTaskPage({ taskId: task.id })
          localTaskSessionPanelStore.getState().open(session, 'wide')
        }}
        className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full border border-input bg-popover/95 px-1.5 text-2xs text-muted-foreground shadow-xs transition-colors hover:bg-accent hover:text-foreground"
      >
        <PanelLeftClose className="size-3" />
        {t('localTasks.sessionChip.backToPanel', 'Back to side')}
      </button>
    ) : null
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1', className)}>
      {iconOnly ? null : backToPanel}
      <Popover open={open} onOpenChange={setOpen}>
        {iconOnly ? (
          <LocalTaskToolbarTrigger label={label} preload={() => void loadChipCard()} />
        ) : (
          <PopoverTrigger asChild>
            <button
              type="button"
              title={label}
              aria-label={label}
              onPointerDown={(event) => event.stopPropagation()}
              onPointerEnter={() => void loadChipCard()}
              onFocus={() => void loadChipCard()}
              onClick={(event) => event.stopPropagation()}
              className={cn(
                'inline-flex h-5 min-w-0 shrink items-center gap-1 rounded-full border border-input bg-popover/95 px-1.5 text-2xs text-foreground shadow-xs transition-colors hover:bg-accent data-[state=open]:bg-accent',
                compact ? 'max-w-52' : 'max-w-72',
                !task && 'border-dashed text-muted-foreground'
              )}
            >
              {task ? (
                <>
                  {status ? (
                    <LocalTaskStatusIcon
                      category={status.category}
                      color={status.color}
                      className="size-3"
                    />
                  ) : null}
                  <span className="min-w-0 truncate">{task.title}</span>
                  <span className="shrink-0 text-muted-foreground">· {task.ref}</span>
                  {suggested ? (
                    <Sparkles
                      aria-label={t('localTasks.recommend.newSuggestion', 'New suggestion')}
                      className="size-3 shrink-0 text-muted-foreground"
                    />
                  ) : null}
                </>
              ) : (
                <>
                  <Link2 className="size-3 shrink-0" />
                  <span className="truncate">{label}</span>
                </>
              )}
              <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
            </button>
          </PopoverTrigger>
        )}
        <PopoverContent
          align="end"
          collisionPadding={8}
          className="w-88 max-w-(--radix-popover-content-available-width)"
          // Why: focusing the first control on open drew a focus ring before any key press.
          onOpenAutoFocus={(event) => event.preventDefault()}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="p-3">
            {iconOnly && backToPanel ? <div className="mb-2">{backToPanel}</div> : null}
            {open ? (
              <Suspense fallback={null}>
                <LocalTaskSessionChipCard
                  pane={{ ...pane, hostId }}
                  session={session}
                  onDone={() => setOpen(false)}
                />
              </Suspense>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
    </span>
  )
}
