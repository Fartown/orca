import { LOCAL_TASK_SOURCE_HIDDEN_PREFERENCE_KEY } from '../../../shared/local-tasks/local-task-source-visibility'
import type { LocalTasksStatus } from '../../../shared/local-tasks/local-task-types'
import type { LocalTasksPartition } from './local-tasks-partition'

/**
 * A `localTasks.status` answer as a partition patch. Preferences it reports only seed keys not
 * read yet: once read, the preference stream owns the value so a stale status cannot undo a write.
 */
export function localTasksStatusPatch(
  partition: Pick<LocalTasksPartition, 'preferences'>,
  status: LocalTasksStatus
): Partial<LocalTasksPartition> {
  const held = partition.preferences
  const seeded: Record<string, string | null> = {}
  if (status.taskBrief !== undefined && !('taskBrief' in held)) {
    seeded.taskBrief = status.taskBrief ? '1' : '0'
  }
  if (status.sessionSend !== undefined && !('sessionSend' in held)) {
    seeded.sessionSend = status.sessionSend
  }
  if (status.sourceHidden !== undefined && !(LOCAL_TASK_SOURCE_HIDDEN_PREFERENCE_KEY in held)) {
    seeded[LOCAL_TASK_SOURCE_HIDDEN_PREFERENCE_KEY] = status.sourceHidden ? '1' : null
  }
  return {
    hostState: status.state,
    hostReason: status.reason,
    installationId: status.installationId ?? null,
    projectCount: status.projectCount ?? 'unreported',
    recommendationsSupported: status.recommendations === true,
    autoRecommend: status.autoRecommend ?? null,
    ...(Object.keys(seeded).length > 0 ? { preferences: { ...held, ...seeded } } : {})
  }
}
