import { useState } from 'react'
import { runWhileBusy } from './recommendation-busy-action'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { LocalTaskRecommendation } from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { useLocalTasksDomain } from '@/local-tasks/local-tasks-domain-store'
import { useLocalTaskRowWriteReason } from '@/local-tasks/local-task-write-reason'
import { resolveSessionRecommendationSuggestion } from './use-session-recommendation'

function Change({
  label,
  before,
  after
}: {
  label: string
  before: string | null
  after: string
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 gap-2">
      <span className="w-10 shrink-0 text-muted-foreground">{label}</span>
      <span className="line-clamp-3 min-w-0 break-words">
        {before ? (
          <>
            <span className="text-muted-foreground line-through">{before}</span>
            <span className="text-muted-foreground"> → </span>
          </>
        ) : null}
        <span className="text-foreground">{after}</span>
      </span>
    </div>
  )
}

/** A linked session's new suggestion: what would change, applied to the task only when taken. */
export function LinkedTaskSuggestion({
  row
}: {
  row: LocalTaskRecommendation
}): React.JSX.Element | null {
  const t = useTranslate()
  const tasks = useLocalTasksDomain((state) => state.tasks)
  const task = row.taskId ? tasks.find((candidate) => candidate.id === row.taskId) : undefined
  const parentTitle = (id: string | null | undefined): string | null =>
    id ? (tasks.find((candidate) => candidate.id === id)?.title ?? null) : null
  const writeReason = useLocalTaskRowWriteReason(row.id)
  const [busy, setBusy] = useState(false)
  const suggestion = row.suggestion
  if (!suggestion || !task) {
    return null
  }
  const changes = [
    suggestion.title !== undefined && suggestion.title !== task.title
      ? {
          label: t('localTasks.recommend.field.title', 'Title'),
          before: task.title,
          after: suggestion.title
        }
      : null,
    suggestion.description !== undefined && suggestion.description !== task.description
      ? {
          label: t('localTasks.recommend.field.description', 'Description'),
          before: null,
          after: suggestion.description
        }
      : null,
    suggestion.parentId !== undefined && suggestion.parentId !== task.parentId
      ? {
          label: t('localTasks.recommend.field.parent', 'Parent'),
          before: parentTitle(task.parentId),
          after: parentTitle(suggestion.parentId) ?? t('localTasks.field.noParent', 'No parent')
        }
      : null
  ].filter((change) => change !== null)
  if (changes.length === 0) {
    return null
  }
  const resolve = (decision: 'apply' | 'ignore'): Promise<void> =>
    runWhileBusy(setBusy, true, false, () => resolveSessionRecommendationSuggestion(row, decision))
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border/60 p-2">
      <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
        <Sparkles className="size-3 shrink-0" />
        <span className="truncate">
          {t(
            'localTasks.recommend.suggestionCaption',
            'New suggestion · from the latest conversation'
          )}
        </span>
      </div>
      <div className="flex flex-col gap-1 text-xs">
        {changes.map((change) => (
          <Change key={change.label} {...change} />
        ))}
      </div>
      <div className="flex justify-end gap-1">
        <Button
          size="xs"
          variant="ghost"
          disabled={busy || writeReason !== null}
          onClick={() => void resolve('ignore')}
        >
          {t('localTasks.recommend.ignore', 'Ignore')}
        </Button>
        <Button
          size="xs"
          variant="secondary"
          disabled={busy || writeReason !== null}
          onClick={() => void resolve('apply')}
        >
          {t('localTasks.recommend.apply', 'Apply')}
        </Button>
      </div>
    </div>
  )
}
