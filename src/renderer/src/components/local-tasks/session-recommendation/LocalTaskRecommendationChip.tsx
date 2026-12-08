import { lazy, Suspense, useState, type ReactNode } from 'react'
import { runWhileBusy } from './recommendation-busy-action'
import { toast } from 'sonner'
import { AlertCircle, Check, ChevronDown, Sparkles, Unplug, X } from 'lucide-react'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { LocalTaskToolbarTrigger } from '../LocalTaskToolbarTrigger'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { LocalTaskRecommendation } from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { localTaskRecommendationShownFailure } from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-failures'
import { useLocalTasksDomain } from '@/local-tasks/local-tasks-domain-store'
import { localTaskRecommendationClient } from '@/local-tasks/session-recommendation/local-task-recommendation-client'
import {
  cancelSessionRecommendation,
  dismissSessionRecommendation,
  generateSessionRecommendation,
  openManualTaskForSession,
  runRecommendationWrite,
  type SessionRecommendation
} from './use-session-recommendation'
import type { RecommendationConflict } from './RecommendationNotice'

// Why lazy: every header mounts the chip; the card and its pickers load when it opens.
const loadCard = () => import('./LocalTaskRecommendationCard')
const LocalTaskRecommendationCard = lazy(() =>
  loadCard().then((module) => ({ default: module.LocalTaskRecommendationCard }))
)
const LocalTaskProjectCreatorDialog = lazy(() =>
  import('../LocalTaskProjectCreatorDialog').then((module) => ({
    default: module.LocalTaskProjectCreatorDialog
  }))
)

// The same outline as the linked chip's trigger (`LocalTaskSessionChip`).
const PILL =
  'inline-flex h-5 min-w-0 shrink items-center gap-1 rounded-full border border-dashed border-input bg-popover/95 px-1.5 text-2xs text-foreground shadow-xs transition-colors'

function InlineIcon({
  label,
  disabled,
  onClick,
  children
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
      className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
    >
      {children}
    </button>
  )
}

/** What a pending draft proposes, in the chip's few words. */
function usePendingLabel(row: LocalTaskRecommendation): { label: string; title: string } {
  const t = useTranslate()
  const draft = row.draft
  const targetId = draft?.kind === 'existing' ? draft.taskId : null
  const target = useLocalTasksDomain((state) =>
    targetId ? state.tasks.find((task) => task.id === targetId)?.title : undefined
  )
  if (draft?.kind === 'existing') {
    return {
      label: t('localTasks.recommend.chip.existing', 'Suggested for:'),
      title: target ?? ''
    }
  }
  if (draft?.kind === 'choose') {
    return {
      label: t('localTasks.recommend.chip.new', 'Suggested:'),
      title: t('localTasks.recommend.chip.choose', '{{count}} tasks fit, pick one', {
        count: draft.candidateIds.length
      })
    }
  }
  return {
    label: t('localTasks.recommend.chip.new', 'Suggested:'),
    title: draft?.task.title ?? ''
  }
}

function PendingFace({
  row,
  offline
}: {
  row: LocalTaskRecommendation
  offline: boolean
}): React.JSX.Element {
  const { label, title } = usePendingLabel(row)
  return (
    <>
      {offline ? (
        <Unplug className="size-3 shrink-0 text-status-warning" />
      ) : (
        <Sparkles className="size-3 shrink-0 text-muted-foreground" />
      )}
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate">{title}</span>
      <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
    </>
  )
}

/**
 * The header chip of a session with no task and a recommendation row: analyzing, a suggestion to
 * confirm or decline, a failure, or the bare 生成任务 entry. Confirming never shows the task early.
 */
export function LocalTaskRecommendationChip({
  recommendation,
  row,
  compact = false,
  iconOnly = false,
  className
}: {
  recommendation: SessionRecommendation
  row: LocalTaskRecommendation
  compact?: boolean
  iconOnly?: boolean
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState<RecommendationConflict | null>(null)
  const [creatingProjects, setCreatingProjects] = useState(false)
  const blocked = recommendation.writeReason !== null
  const run = (action: () => Promise<unknown>): Promise<void> =>
    runWhileBusy(setBusy, true, false, action)
  const generate = () =>
    run(() => generateSessionRecommendation(recommendation.endpoint, recommendation.session))
  const confirm = () =>
    run(async () => {
      if (!row.draft) {
        return
      }
      const draft = row.draft
      const outcome = await runRecommendationWrite(
        () => localTaskRecommendationClient.confirm(row, draft),
        recommendation.endpoint
      )
      if (outcome?.outcome === 'stale') {
        toast.message(t('localTasks.recommend.updated', 'The suggestion was updated.'))
        setOpen(true)
      } else if (outcome?.outcome === 'conflict') {
        setConflict({ linkedTaskId: outcome.linkedTaskId })
        setOpen(true)
      }
    })
  if (!iconOnly && row.state === 'analyzing') {
    return (
      <span className={cn(PILL, 'text-muted-foreground', className)}>
        <LoadingSpinner className="size-3" />
        <span className="truncate">
          {t('localTasks.recommend.chip.analyzing', 'Working out a task…')}
        </span>
        <InlineIcon
          label={t('localTasks.recommend.stop', 'Stop')}
          disabled={busy || blocked}
          onClick={() => void run(() => cancelSessionRecommendation(row))}
        >
          <X className="size-3" />
        </InlineIcon>
      </span>
    )
  }
  const entryAction =
    row.state !== 'analyzing' &&
    row.state !== 'pending' &&
    !localTaskRecommendationShownFailure(row) &&
    !conflict ? (
      <button
        type="button"
        disabled={busy || blocked}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          void generate()
        }}
        className={cn(
          PILL,
          'text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-60',
          className
        )}
      >
        <Sparkles className="size-3 shrink-0" />
        <span className="truncate">{t('localTasks.recommend.chip.entry', 'Make a task')}</span>
      </button>
    ) : null
  if (!iconOnly && entryAction) {
    return entryAction
  }
  const choose = row.draft?.kind === 'choose'
  return (
    <span className={iconOnly ? 'inline-flex' : cn(PILL, open && 'bg-accent', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        {iconOnly ? (
          <LocalTaskToolbarTrigger
            label={t('localTasks.mention.tasks', 'Tasks')}
            preload={() => void loadCard()}
          />
        ) : (
          <PopoverTrigger asChild>
            <button
              type="button"
              onPointerDown={(event) => event.stopPropagation()}
              onPointerEnter={() => void loadCard()}
              onFocus={() => void loadCard()}
              onClick={(event) => event.stopPropagation()}
              className={cn(
                'inline-flex min-w-0 items-center gap-1 rounded-full',
                row.state === 'pending' && !conflict
                  ? compact
                    ? 'max-w-56'
                    : 'max-w-64'
                  : 'max-w-52'
              )}
            >
              {row.state === 'pending' && !conflict ? (
                <PendingFace row={row} offline={recommendation.offline} />
              ) : (
                <>
                  <AlertCircle className="size-3 shrink-0 text-status-warning" />
                  <span className="truncate">
                    {conflict
                      ? t('localTasks.recommend.chip.taken', 'Already linked')
                      : t('localTasks.recommend.chip.failed', 'No task worked out')}
                  </span>
                  <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
                </>
              )}
            </button>
          </PopoverTrigger>
        )}
        <PopoverContent
          align="end"
          collisionPadding={8}
          className="w-96 max-w-(--radix-popover-content-available-width)"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="p-3">
            {entryAction ??
              (open ? (
                <Suspense fallback={null}>
                  <LocalTaskRecommendationCard
                    recommendation={recommendation}
                    row={row}
                    conflict={conflict}
                    onConflict={setConflict}
                    onDone={() => setOpen(false)}
                    onManual={() => openManualTaskForSession(recommendation.session)}
                    onGenerateProjects={() => {
                      setOpen(false)
                      setCreatingProjects(true)
                    }}
                  />
                </Suspense>
              ) : null)}
          </div>
        </PopoverContent>
      </Popover>
      {!iconOnly && row.state === 'pending' && !conflict ? (
        <>
          <span className="h-3 w-px shrink-0 bg-border" aria-hidden />
          <InlineIcon
            label={t('localTasks.recommend.confirm', 'Confirm')}
            disabled={busy || blocked || choose}
            onClick={() => void confirm()}
          >
            <Check className="size-3" />
          </InlineIcon>
          <InlineIcon
            label={t('localTasks.recommend.dismiss', 'Not this')}
            disabled={busy || blocked}
            onClick={() => void run(() => dismissSessionRecommendation(row))}
          >
            <X className="size-3" />
          </InlineIcon>
        </>
      ) : null}
      {creatingProjects ? (
        <Suspense fallback={null}>
          <LocalTaskProjectCreatorDialog open onOpenChange={setCreatingProjects} />
        </Suspense>
      ) : null}
    </span>
  )
}
