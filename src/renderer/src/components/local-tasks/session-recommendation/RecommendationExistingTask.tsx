import { useTranslate } from '@/i18n/use-translate'
import type { LocalTask } from '../../../../../shared/local-tasks/local-task-types'
import type { LocalTaskIndex } from '@/local-tasks/local-task-grouping'
import { LocalTaskSummaryCard } from '../LocalTaskSummaryCard'
import { RecommendationReason } from './RecommendationNotice'

/** The session belongs to a task that already exists: that task at a glance, and why. */
export function RecommendationExistingTask({
  task,
  index,
  reason
}: {
  task: LocalTask
  index: LocalTaskIndex
  reason: string
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <LocalTaskSummaryCard
        task={task}
        index={index}
        caption={t('localTasks.recommend.existingCaption', '{{ref}} · Suggested for this session', {
          ref: task.ref
        })}
      />
      {reason ? <RecommendationReason>{reason}</RecommendationReason> : null}
    </>
  )
}
