import { useState } from 'react'
import { ArrowUpRight, Link2, RotateCw, Unlink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import type { LocalTaskSessionLink } from '../../../../shared/local-tasks/local-task-link-types'
import { openLocalTaskPage } from '@/local-tasks/local-task-navigation'
import { unlinkLocalTaskSession } from '@/local-tasks/local-task-workspace-linking'
import { useLocalTaskRowWriteReason } from '@/local-tasks/local-task-write-reason'
import type { LocalTaskSessionPane } from './LocalTaskSessionChip'
import { LocalTaskSessionLinkChooser } from './LocalTaskSessionLinkChooser'
import { LocalTaskSummaryCard } from './LocalTaskSummaryCard'
import { useLocalTaskIndex } from './use-local-task-list-model'
import { useLocalTaskSessionPlace } from './use-local-task-session-place'
import { LinkedTaskSuggestion } from './session-recommendation/LinkedTaskSuggestion'
import {
  generateSessionRecommendation,
  useSessionRecommendation,
  type SessionRecommendation
} from './session-recommendation/use-session-recommendation'

/** Regenerate and unlink; regenerating needs the library's row for this session. */
function LinkedCardFooter({
  recommendation,
  session,
  onDone
}: {
  recommendation: SessionRecommendation | null
  session: LocalTaskSessionLink
  onDone: () => void
}): React.JSX.Element {
  const writeReason = useLocalTaskRowWriteReason(session.id)
  const row = recommendation?.row?.state === 'linked' ? recommendation.row : null
  // Why updatedAt: the row moves on once the new analysis lands, with or without a suggestion.
  const [askedAt, setAskedAt] = useState<number | null>(null)
  const regenerating = row !== null && askedAt === row.updatedAt
  return (
    <div className="flex items-center gap-1 border-t border-border/60 pt-2">
      {row && recommendation ? (
        <Button
          size="xs"
          variant="ghost"
          disabled={recommendation.writeReason !== null || regenerating}
          onClick={async () => {
            const result = await generateSessionRecommendation(
              recommendation.endpoint,
              recommendation.session
            )
            setAskedAt(result?.recommendation.updatedAt ?? null)
          }}
        >
          <RotateCw className={regenerating ? 'motion-safe:animate-spin' : undefined} />
          {regenerating
            ? translate('localTasks.recommend.regenerating', 'Regenerating…')
            : translate('localTasks.recommend.regenerate', 'Regenerate')}
        </Button>
      ) : null}
      <Button
        size="xs"
        variant="ghost"
        className="ml-auto"
        disabled={writeReason !== null}
        onClick={() => {
          onDone()
          void unlinkLocalTaskSession(session.id)
        }}
      >
        <Unlink />
        {translate('localTasks.links.unlink', 'Unlink')}
      </Button>
    </div>
  )
}

/** The card behind a linked session's chip: the task at a glance, then relink or open it. */
function LinkedCard({
  pane,
  session,
  onDone
}: {
  pane: LocalTaskSessionPane & { hostId: string }
  session: LocalTaskSessionLink
  onDone: () => void
}): React.JSX.Element | null {
  const { index } = useLocalTaskIndex()
  const [relinking, setRelinking] = useState(false)
  const writeReason = useLocalTaskRowWriteReason(session.id)
  const place = useLocalTaskSessionPlace(session)
  const recommendation = useSessionRecommendation(pane)
  const linkedRow = recommendation?.row?.state === 'linked' ? recommendation.row : null
  const task = index.tasksById.get(session.taskId)
  if (!task) {
    return null
  }
  if (relinking) {
    return (
      <LocalTaskSessionLinkChooser
        pane={pane}
        replacing={session}
        onDone={onDone}
        onBack={() => setRelinking(false)}
      />
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <LocalTaskSummaryCard
        task={task}
        index={index}
        place={place}
        caption={translate(
          'localTasks.sessionChip.belongs',
          '{{ref}} · This session belongs to it',
          {
            ref: task.ref
          }
        )}
      />
      {linkedRow ? <LinkedTaskSuggestion row={linkedRow} /> : null}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          disabled={writeReason !== null}
          onClick={() => setRelinking(true)}
        >
          <Link2 className="size-3.5" />
          {translate('localTasks.sessionChip.relink', 'Link to another task…')}
        </Button>
        <Button
          size="sm"
          className="flex-1"
          onClick={() => {
            onDone()
            openLocalTaskPage({ taskId: task.id })
          }}
        >
          <ArrowUpRight className="size-3.5" />
          {translate('localTasks.links.openTaskShort', 'Open task')}
        </Button>
      </div>
      {/* Why in the card: no page notice is on screen in a session header. */}
      {writeReason ? <p className="text-2xs text-muted-foreground">{writeReason}</p> : null}
      <LinkedCardFooter recommendation={recommendation} session={session} onDone={onDone} />
    </div>
  )
}

/** Mounted only while the chip's popover is open. */
export function LocalTaskSessionChipCard({
  pane,
  session,
  onDone
}: {
  pane: LocalTaskSessionPane & { hostId: string }
  session: LocalTaskSessionLink | null
  onDone: () => void
}): React.JSX.Element | null {
  return session ? (
    <LinkedCard pane={pane} session={session} onDone={onDone} />
  ) : (
    <LocalTaskSessionLinkChooser pane={pane} onDone={onDone} />
  )
}
