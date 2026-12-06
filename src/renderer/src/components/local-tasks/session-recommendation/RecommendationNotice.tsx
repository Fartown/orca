import type { ReactNode } from 'react'
import { AlertCircle, ArrowUpRight, Info, RotateCw, Sparkles, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { useLocalTasksDomain } from '@/local-tasks/local-tasks-domain-store'
import { openLocalTaskPage } from '@/local-tasks/local-task-navigation'

/** Confirming found the session linked elsewhere first; nothing was created. */
export type RecommendationConflict = { linkedTaskId: string }

export function RecommendationCaption({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
      <Sparkles className="size-3 shrink-0" />
      <span className="truncate">{children}</span>
    </div>
  )
}

export function RecommendationReason({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-start gap-1.5 rounded-md bg-muted/50 px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">
      <Info className="mt-0.5 size-3.5 shrink-0" />
      <div className="flex min-w-0 flex-col gap-1">{children}</div>
    </div>
  )
}

/** A reason the card can't go ahead, said in the card rather than in a tooltip. */
export function RecommendationNotice({
  icon,
  children
}: {
  icon: 'offline' | 'error'
  children: ReactNode
}): React.JSX.Element {
  const Icon = icon === 'offline' ? Unplug : AlertCircle
  return (
    <p className="flex items-start gap-1.5 text-xs leading-relaxed text-status-warning">
      <Icon className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

/** Why writes are blocked: the library's Orca out of contact, or another library state. */
export function RecommendationBlockedNotice({
  offline,
  libraryLabel,
  reason
}: {
  offline: boolean
  libraryLabel: string
  reason: string
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <RecommendationNotice icon="offline">
      {offline
        ? t(
            'localTasks.recommend.offline',
            'The task library is on {{host}}, which is not connected. The task can be created once it is back; the fields can be changed now.',
            { host: libraryLabel }
          )
        : reason}
    </RecommendationNotice>
  )
}

/** A regeneration in progress, with the way to stop it. */
export function RecommendationAnalyzing({
  disabled,
  onStop
}: {
  disabled: boolean
  onStop: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <LoadingSpinner className="size-3.5" />
      <span className="min-w-0 flex-1">
        {t(
          'localTasks.recommend.analyzingLong',
          'Working out a task from the latest conversation…'
        )}
      </span>
      <Button size="xs" variant="ghost" disabled={disabled} onClick={onStop}>
        {t('localTasks.recommend.stop', 'Stop')}
      </Button>
    </div>
  )
}

/** The analysis produced nothing: why, then a manual task or another try; never retried on its own. */
export function RecommendationFailed({
  reason,
  disabled,
  onManual,
  onRetry
}: {
  reason: string
  disabled: boolean
  onManual: () => void
  onRetry: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-col gap-3">
      <RecommendationNotice icon="error">
        {t('localTasks.recommend.failedWith', 'No task worked out: {{reason}}', { reason })}
      </RecommendationNotice>
      <div className="flex items-center gap-1 border-t border-border/60 pt-3">
        <Button size="xs" variant="ghost" onClick={onManual}>
          {t('localTasks.recommend.manual', 'New task by hand…')}
        </Button>
        <Button size="sm" className="ml-auto" disabled={disabled} onClick={onRetry}>
          <RotateCw />
          {t('localTasks.recommend.retry', 'Try again')}
        </Button>
      </div>
    </div>
  )
}

/** d13: the session was linked elsewhere first; open that task, or relink by recommendation. */
export function RecommendationConflictView({
  conflict,
  busy,
  disabled,
  onDone,
  onRelink
}: {
  conflict: RecommendationConflict
  busy: boolean
  disabled: boolean
  onDone: () => void
  onRelink: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const task = useLocalTasksDomain((state) =>
    state.tasks.find((candidate) => candidate.id === conflict.linkedTaskId)
  )
  return (
    <div className="flex flex-col gap-3">
      <RecommendationNotice icon="error">
        {task
          ? t(
              'localTasks.recommend.conflict',
              'No task was created: this session was just linked to {{ref}} “{{title}}” elsewhere.',
              { ref: task.ref, title: task.title }
            )
          : t(
              'localTasks.recommend.conflictUnknown',
              'No task was created: this session was just linked to another task elsewhere.'
            )}
      </RecommendationNotice>
      <div className="flex items-center gap-1 border-t border-border/60 pt-3">
        {task ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              onDone()
              openLocalTaskPage({ taskId: task.id })
            }}
          >
            <ArrowUpRight />
            {t('localTasks.recommend.openRef', 'Open {{ref}}', { ref: task.ref })}
          </Button>
        ) : null}
        <Button size="sm" className="ml-auto" disabled={disabled || busy} onClick={onRelink}>
          {busy ? <LoadingSpinner className="size-3.5" /> : null}
          {t('localTasks.recommend.relinkAnyway', 'Create as suggested and relink')}
        </Button>
      </div>
    </div>
  )
}
