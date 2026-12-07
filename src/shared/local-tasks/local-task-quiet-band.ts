import type { LocalTaskIndex } from './local-task-grouping'
import type { LocalTaskSessionLink } from './local-task-link-types'
import { localTaskDescendantIds } from './local-task-tree'
import type { LocalTask } from './local-task-types'

/** Started work with no sign of life for this long moves to the list's "quiet lately" group. */
export const LOCAL_TASK_QUIET_AFTER_MS = 7 * 24 * 60 * 60 * 1000

function lastSignOfLife(task: LocalTask, openedAt: ReadonlyMap<string, number>): number {
  return Math.max(task.updatedAt, task.latestProgress?.at ?? 0, openedAt.get(task.id) ?? 0)
}

/**
 * The list's "quiet lately" group, the same on every client: top-level started tasks whose own and
 * subtasks' latest edit, writeback or session start is older than `LOCAL_TASK_QUIET_AFTER_MS`.
 * A family "Needs you" shows any of stays out. Like the band's ids, each comes with its shown subtasks.
 */
export function buildLocalTaskQuietIds(args: {
  index: Pick<LocalTaskIndex, 'tasksById' | 'statusesById' | 'childrenByParentId'>
  visibleIds: ReadonlySet<string>
  sessions: readonly Pick<LocalTaskSessionLink, 'taskId' | 'openedAt'>[]
  bandIds: ReadonlySet<string>
  now: number
}): ReadonlySet<string> {
  const { index, visibleIds, bandIds } = args
  const openedAt = new Map<string, number>()
  for (const session of args.sessions) {
    openedAt.set(session.taskId, Math.max(openedAt.get(session.taskId) ?? 0, session.openedAt))
  }
  const quiet = new Set<string>()
  for (const id of visibleIds) {
    const task = index.tasksById.get(id)
    if (
      !task ||
      task.parentId !== null ||
      index.statusesById.get(task.statusId)?.category !== 'started'
    ) {
      continue
    }
    const family = [id, ...localTaskDescendantIds(id, index.childrenByParentId)]
    if (family.some((memberId) => bandIds.has(memberId))) {
      continue
    }
    const latest = Math.max(
      ...family.map((memberId) => {
        const member = index.tasksById.get(memberId)
        return member ? lastSignOfLife(member, openedAt) : 0
      })
    )
    if (args.now - latest > LOCAL_TASK_QUIET_AFTER_MS) {
      for (const memberId of family) {
        if (visibleIds.has(memberId)) {
          quiet.add(memberId)
        }
      }
    }
  }
  return quiet
}
