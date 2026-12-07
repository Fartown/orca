import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import { useLocalTasksDomain } from '@/local-tasks/local-tasks-domain-store'
import {
  groupLocalTaskPendingDrafts,
  type LocalTaskPendingDraft
} from '@/local-tasks/session-recommendation/local-task-pending-drafts'
import { LocalTaskPendingDraftRow } from './LocalTaskPendingDraftRow'

function Section({
  title,
  drafts,
  now
}: {
  title: string
  drafts: readonly LocalTaskPendingDraft[]
  now: number
}): React.JSX.Element | null {
  if (drafts.length === 0) {
    return null
  }
  return (
    <section className="flex flex-col gap-2">
      <h3 className="px-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
        <span className="ml-1.5 tabular-nums">{drafts.length}</span>
      </h3>
      <ul className="flex flex-col gap-2">
        {drafts.map((draft) => (
          <LocalTaskPendingDraftRow key={draft.row.id} draft={draft} now={now} />
        ))}
      </ul>
    </section>
  )
}

/**
 * Sessions whose task draft nobody answered yet (Fartown/orca#203): those still open, those that
 * ended, and, folded, those that ended two weeks ago or more.
 */
export function LocalTaskPendingDrafts(): React.JSX.Element {
  const t = useTranslate()
  const now = useNow(60_000)
  const partitions = useLocalTasksDomain((state) => state.partitions)
  const groups = useMemo(() => groupLocalTaskPendingDrafts(partitions, now), [partitions, now])
  const [archiveOpen, setArchiveOpen] = useState(false)
  const empty = groups.open.length + groups.closed.length + groups.archived.length === 0
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto pr-1 scrollbar-sleek">
      {empty ? (
        <p className="px-1 py-6 text-sm text-muted-foreground">
          {t(
            'localTasks.drafts.empty',
            'No drafts waiting. A session gets one after its first message; confirm it to make a task.'
          )}
        </p>
      ) : null}
      <Section
        title={t('localTasks.drafts.open', 'Sessions open')}
        drafts={groups.open}
        now={now}
      />
      <Section
        title={t('localTasks.drafts.closed', 'Sessions closed')}
        drafts={groups.closed}
        now={now}
      />
      {groups.archived.length > 0 ? (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            aria-expanded={archiveOpen}
            onClick={() => setArchiveOpen(!archiveOpen)}
            className="flex items-center gap-1 self-start px-1 text-xs text-muted-foreground hover:text-foreground"
          >
            {archiveOpen ? (
              <ChevronDown className="size-3.5" />
            ) : (
              <ChevronRight className="size-3.5" />
            )}
            {t('localTasks.drafts.archive', 'Closed two weeks ago or more ({{count}})', {
              count: groups.archived.length
            })}
          </button>
          {archiveOpen ? (
            <ul className="flex flex-col gap-2">
              {groups.archived.map((draft) => (
                <LocalTaskPendingDraftRow key={draft.row.id} draft={draft} now={now} />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
