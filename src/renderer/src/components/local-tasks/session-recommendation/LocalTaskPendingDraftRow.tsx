import { Suspense, lazy, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ArrowUpRight, GitBranch, Play, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { formatLocalTaskTime } from '@/local-tasks/local-task-time'
import { revealLocalTaskSession } from '@/local-tasks/local-task-session-reveal'
import { selectLocalTaskSessionGivenName } from '@/local-tasks/local-task-session-tab-label'
import {
  selectLocalTasksPartition,
  useLocalTasksDomain
} from '@/local-tasks/local-tasks-domain-store'
import { localTaskLibraryWriteReason } from '@/local-tasks/local-task-write-reason'
import {
  continueLocalTaskDraftSession,
  localTaskDraftContinueBlock
} from '@/local-tasks/session-recommendation/local-task-draft-session-continue'
import {
  carryOnLocalTaskDraftInNewSession,
  localTaskDraftNewSessionOffered
} from '@/local-tasks/session-recommendation/local-task-draft-new-session'
import type { LocalTaskPendingDraft } from '@/local-tasks/session-recommendation/local-task-pending-drafts'
import { nameLocalTaskRuleDraft } from '@/local-tasks/session-recommendation/local-task-recommendation-session-title'
import { useAppStore } from '@/store'
import { useLocalTaskHostLabel } from '../LocalTaskHostLabel'
import type { RecommendationConflict } from './RecommendationNotice'
import { recommendationNewTaskDraft } from './recommendation-draft-state'
import {
  dismissSessionRecommendation,
  openManualTaskForSession,
  type SessionRecommendation
} from './use-session-recommendation'

const LocalTaskRecommendationCard = lazy(() =>
  import('./LocalTaskRecommendationCard').then((module) => ({
    default: module.LocalTaskRecommendationCard
  }))
)

/** One draft in the list: what the session was about, where it stands, and what to do with it. */
export function LocalTaskPendingDraftRow({
  draft,
  now
}: {
  draft: LocalTaskPendingDraft
  now: number
}): React.JSX.Element | null {
  const t = useTranslate()
  const { endpoint, unverifiable } = draft
  const closed = (draft.row.closedAt ?? null) !== null
  const sessionName = useAppStore((state) =>
    closed
      ? null
      : selectLocalTaskSessionGivenName(state, {
          worktreeId: draft.row.session.worktreeId,
          paneKey: draft.row.session.paneKey ?? null,
          tabId: null,
          sessionId: draft.row.session.sessionId ?? null
        })
  )
  const row = useMemo(
    () => nameLocalTaskRuleDraft(draft.row, sessionName) ?? draft.row,
    [draft.row, sessionName]
  )
  const libraryLabel = useLocalTaskHostLabel(endpoint)
  const writeReason = useLocalTasksDomain((state) =>
    localTaskLibraryWriteReason(selectLocalTasksPartition(state, endpoint), libraryLabel)
  )
  const projects = useLocalTasksDomain(
    useShallow((state) => selectLocalTasksPartition(state, endpoint)?.projects ?? [])
  )
  const [open, setOpen] = useState(false)
  const [conflict, setConflict] = useState<RecommendationConflict | null>(null)
  const [busy, setBusy] = useState(false)
  if (!row.draft) {
    return null
  }
  const task = recommendationNewTaskDraft(row.draft)
  const project = task.newProject
    ? t('localTasks.recommend.newProject', 'New project: {{name}}', { name: task.newProject.name })
    : (projects.find((candidate) => candidate.id === task.projectId)?.name ?? null)
  const recommendation: SessionRecommendation = {
    endpoint,
    row,
    shown: true,
    writeReason,
    offline: unverifiable,
    libraryLabel,
    session: row.session
  }
  const state = unverifiable
    ? t('localTasks.drafts.unverifiable', 'Cannot tell: {{host}} is out of contact', {
        host: libraryLabel
      })
    : closed
      ? t('localTasks.drafts.closedAt', 'Session closed {{time}}', {
          time: formatLocalTaskTime(row.closedAt ?? now, now)
        })
      : t('localTasks.drafts.running', 'Session open')
  const continueBlock = closed ? localTaskDraftContinueBlock(row) : null
  // Why not without a workspace: there is nowhere to open the new session.
  const canStartAnew = closed && localTaskDraftNewSessionOffered(row)
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-border/60 p-3">
      <div className="flex min-w-0 items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-sm font-medium text-foreground">{task.task.title}</span>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            {project ? <span className="truncate">{project}</span> : null}
            {row.branch ? (
              <span className="flex min-w-0 items-center gap-1">
                <GitBranch className="size-3 shrink-0" />
                <span className="truncate font-mono text-2xs">{row.branch}</span>
              </span>
            ) : null}
            {row.agent ? <span className="capitalize">{row.agent}</span> : null}
            <span>{state}</span>
            {continueBlock ? <span>{continueBlock}</span> : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {continueBlock && canStartAnew ? (
            <Button
              size="xs"
              variant="ghost"
              disabled={busy || unverifiable}
              onClick={() => {
                setBusy(true)
                void carryOnLocalTaskDraftInNewSession(row, task.task.title).finally(() =>
                  setBusy(false)
                )
              }}
            >
              <Plus />
              {t('localTasks.drafts.newSession', 'New session')}
            </Button>
          ) : null}
          {continueBlock ? null : closed ? (
            <Button
              size="xs"
              variant="ghost"
              disabled={busy || unverifiable}
              onClick={() => {
                setBusy(true)
                void continueLocalTaskDraftSession(row).finally(() => setBusy(false))
              }}
            >
              <Play />
              {t('localTasks.drafts.continue', 'Continue')}
            </Button>
          ) : (
            <Button
              size="xs"
              variant="ghost"
              onClick={() =>
                revealLocalTaskSession({
                  id: row.id,
                  taskId: '',
                  hostId: row.session.hostId,
                  worktreeId: row.session.worktreeId,
                  instanceId: null,
                  surface: row.session.surface,
                  tabId: null,
                  paneKey: row.session.paneKey ?? null,
                  sessionId: row.session.sessionId ?? null,
                  providerSession: row.providerSessionId ?? null,
                  agent: row.agent ?? null,
                  linkedVia: 'manual',
                  openedAt: row.createdAt ?? row.updatedAt
                })
              }
            >
              <ArrowUpRight />
              {t('localTasks.drafts.openSession', 'Open session')}
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            disabled={busy || writeReason !== null}
            onClick={() => {
              setBusy(true)
              void dismissSessionRecommendation(row).finally(() => setBusy(false))
            }}
          >
            {t('localTasks.recommend.dismiss', 'Not this')}
          </Button>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button size="xs" variant="outline">
                {t('localTasks.drafts.review', 'Review and confirm')}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              collisionPadding={8}
              className="w-96"
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <div className="p-3">
                {open ? (
                  <Suspense fallback={null}>
                    <LocalTaskRecommendationCard
                      recommendation={recommendation}
                      row={row}
                      conflict={conflict}
                      onConflict={setConflict}
                      onDone={() => setOpen(false)}
                      onManual={() => openManualTaskForSession(row.session)}
                    />
                  </Suspense>
                ) : null}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>
      {row.summary ? (
        <p className="line-clamp-3 text-xs leading-relaxed text-foreground">{row.summary.text}</p>
      ) : row.progress ? (
        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
          {row.progress.text}
        </p>
      ) : null}
    </li>
  )
}
