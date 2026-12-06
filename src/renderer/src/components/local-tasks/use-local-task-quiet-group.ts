import { useMemo } from 'react'
import { buildLocalTaskQuietIds } from '../../../../shared/local-tasks/local-task-quiet-band'
import type { LocalTask } from '../../../../shared/local-tasks/local-task-types'
import type {
  LocalTaskGroupBy,
  LocalTaskIndex,
  LocalTaskSortBy,
  LocalTaskVisibility
} from '@/local-tasks/local-task-grouping'
import {
  groupLocalTasksForList,
  type LocalTaskListGroup,
  type LocalTaskQuietGroup
} from '@/local-tasks/local-task-list-groups'
import { useLocalTasksDomain } from '@/local-tasks/local-tasks-domain-store'
import { useNow } from '@/lib/window-activity/use-now'

// Why hourly: the group moves on a 7-day line; a finer clock would only regroup the list more often.
const QUIET_CLOCK_MS = 60 * 60_000

/**
 * Takes started work gone quiet out of the list's groups into a last "Quiet lately" group. Families
 * the Needs you band shows stay where they are; a board keeps every task in its column.
 */
export function useLocalTaskQuietGroup(args: {
  groups: LocalTaskListGroup[]
  enabled: boolean
  scopeTasks: readonly LocalTask[]
  index: LocalTaskIndex
  scopeProjectId: string | null
  visibility: LocalTaskVisibility
  options: { groupBy: LocalTaskGroupBy; sortBy: LocalTaskSortBy }
  shownTaskIds: ReadonlySet<string>
  bandIds: ReadonlySet<string>
}): { groups: LocalTaskListGroup[]; quiet: LocalTaskQuietGroup | null } {
  const { groups, enabled, scopeTasks, index, scopeProjectId, visibility, options } = args
  const { shownTaskIds, bandIds } = args
  const sessions = useLocalTasksDomain((state) => state.links.sessions)
  const now = useNow(QUIET_CLOCK_MS)
  const quietIds = useMemo(
    () =>
      enabled
        ? buildLocalTaskQuietIds({
            index,
            visibleIds: shownTaskIds,
            sessions,
            bandIds,
            now
          })
        : new Set<string>(),
    [enabled, index, shownTaskIds, sessions, bandIds, now]
  )
  return useMemo(() => {
    if (quietIds.size === 0) {
      return { groups, quiet: null }
    }
    const regrouped = groupLocalTasksForList(scopeTasks, index, scopeProjectId, visibility, {
      ...options,
      quietIds
    })
    return {
      groups: regrouped.filter((group) => group.kind !== 'quiet'),
      quiet: regrouped.find((group) => group.kind === 'quiet') ?? null
    }
  }, [quietIds, groups, scopeTasks, index, scopeProjectId, visibility, options])
}
