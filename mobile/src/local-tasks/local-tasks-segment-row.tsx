import { View } from 'react-native'
import { countLocalTaskPendingDrafts } from '../../../src/shared/local-tasks/session-recommendation/local-task-pending-drafts'
import { MobileSegmentedControl } from '../components/controls/MobileSegmentedControl'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import type { LocalTaskSegment } from './local-task-list-projection'
import { localTasksCopy } from './local-tasks-copy'
import { localTaskStylesSheet } from './local-tasks-styles'
import { localTaskPendingDraftsCopy } from './session-recommendation/local-task-pending-drafts-copy'
import type { LocalTaskPendingDraftsRead } from './session-recommendation/use-local-task-pending-drafts-read'

/** What the task page lists: what waits on the user, session drafts to confirm, or the tasks. */
export type LocalTasksPageSegment = 'attention' | 'drafts' | LocalTaskSegment

/** The task page's segments, each with its count. */
export function LocalTasksSegmentRow(props: {
  /** Null out of contact: those items no longer count as needing you. */
  attentionCount: number | null
  /** Absent on a host without session drafts, which then has no such segment. */
  drafts: LocalTaskPendingDraftsRead | undefined
  counts: Record<LocalTaskSegment, number>
  selected: LocalTasksPageSegment
  onSelect: (segment: LocalTasksPageSegment) => void
}) {
  const t = useMobileTranslation()
  const localTaskStyles = useThemedStyles(localTaskStylesSheet)
  const copy = localTasksCopy(t)
  const counted = (label: string, count: number | null) =>
    count === null ? label : `${label} ${count}`
  return (
    <View style={localTaskStyles.segmentRow}>
      <MobileSegmentedControl<LocalTasksPageSegment>
        // Why not `fill`: four labels with counts outgrow equal shares on a narrow phone.
        scrollWhenCrowded
        segments={[
          { value: 'attention', label: counted(copy.work.segmentAttention, props.attentionCount) },
          ...(props.drafts
            ? [
                {
                  value: 'drafts' as const,
                  label: counted(
                    localTaskPendingDraftsCopy(t).title,
                    countLocalTaskPendingDrafts(props.drafts.recommendations, props.drafts.closed)
                  )
                }
              ]
            : []),
          { value: 'started', label: counted(copy.segmentStarted, props.counts.started) },
          { value: 'all', label: counted(copy.segmentAll, props.counts.all) }
        ]}
        selected={props.selected}
        onSelect={props.onSelect}
      />
    </View>
  )
}
