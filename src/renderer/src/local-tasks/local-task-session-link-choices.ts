import type { LocalTask, LocalTaskProject } from '../../../shared/local-tasks/local-task-types'
import type { LocalTaskLinks } from '../../../shared/local-tasks/local-task-link-types'
import { localTaskWorkspaceFamilyIds } from '../../../shared/local-tasks/local-task-hierarchy'
import { isTerminalLocalTaskCategory } from '../../../shared/local-tasks/local-task-model'
import { localTaskEffectiveWorkspace } from '../../../shared/local-tasks/local-task-tree'
import { buildLocalTaskIndex, localTaskCategory } from './local-task-grouping'
import { localTaskEndpointForHost, localTaskIdEndpoint } from './local-task-endpoints'
import { findLocalTaskLinkForWorkspace } from './local-task-link-selectors'

export type LocalTaskSessionLinkChoice = {
  task: LocalTask
  crossHost: boolean
  /** The workspace's own task family, the choices offered before links were relaxed. */
  inWorkspace: boolean
}

/**
 * Tasks a session may link to: its workspace's task family, then the unfinished tasks of the session
 * host's library in `relatedProjectIds` (the session repo's projects), then the rest in list order:
 * that library's other unfinished tasks and tasks a link must reach across hosts.
 */
export function localTaskSessionLinkChoices(
  projects: readonly LocalTaskProject[],
  tasks: readonly LocalTask[],
  links: LocalTaskLinks,
  workspace: { id: string; hostId: string; instanceId?: string },
  relatedProjectIds: ReadonlySet<string> = new Set()
): LocalTaskSessionLinkChoice[] {
  const linked = findLocalTaskLinkForWorkspace(links, workspace)
  const owners = new Set(links.workspaces.map((link) => link.taskId))
  const index = buildLocalTaskIndex(projects, tasks)
  const native = new Set(
    linked ? localTaskWorkspaceFamilyIds(linked.taskId, index, (id) => owners.has(id)) : []
  )
  const workspaces = new Map(links.workspaces.map((link) => [link.taskId, link]))
  const endpoint = localTaskEndpointForHost(workspace.hostId)
  const rank = (choice: LocalTaskSessionLinkChoice): number =>
    choice.inWorkspace
      ? 0
      : !choice.crossHost && relatedProjectIds.has(choice.task.projectId)
        ? 1
        : 2
  return tasks
    .flatMap<LocalTaskSessionLinkChoice>((task) => {
      if (native.has(task.id)) {
        return [{ task, crossHost: false, inWorkspace: true }]
      }
      const target = localTaskEffectiveWorkspace(task, index.tasksById, workspaces)
      if (
        localTaskIdEndpoint(task.id) !== endpoint ||
        (target !== null && target.hostId !== workspace.hostId)
      ) {
        return [{ task, crossHost: true, inWorkspace: false }]
      }
      const category = localTaskCategory(task, index)
      return category && !isTerminalLocalTaskCategory(category)
        ? [{ task, crossHost: false, inWorkspace: false }]
        : []
    })
    .sort((left, right) => rank(left) - rank(right))
}
