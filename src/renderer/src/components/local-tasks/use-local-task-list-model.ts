import { useMemo } from 'react'
import {
  buildLocalTaskIndex,
  countLocalTaskViews,
  tasksInScope,
  type LocalTaskIndex
} from '@/local-tasks/local-task-grouping'
import {
  buildLocalTaskBoardColumns,
  flattenLocalTaskGroups,
  groupLocalTasksForList
} from '@/local-tasks/local-task-list-groups'
import { useLocalTasksDomain } from '@/local-tasks/local-tasks-domain-store'
import { useLocalTaskPage } from '@/local-tasks/local-task-page-store'
import {
  buildLocalTaskNeedsYouRows,
  localTaskIdsNeedingYou
} from '@/local-tasks/local-task-needs-you-rows'
import { useLocalTaskNeedsYou } from '@/local-tasks/local-task-needs-you-store'
import {
  buildLocalTaskNeedsYouBand,
  EMPTY_LOCAL_TASK_BAND
} from '@/local-tasks/local-task-needs-you-band'
import {
  isLocalTaskGroupCollapsed,
  isLocalTaskQuietGroupCollapsed
} from '@/local-tasks/local-task-group-collapse'
import { orderLocalTaskBoardColumns } from '@/local-tasks/local-task-board-order'
import { useLocalTaskEndpointLabels } from '@/local-tasks/local-task-endpoint-labels'
import type { LocalTask, LocalTaskProject } from '../../../../shared/local-tasks/local-task-types'
import { useLocalTaskQuietGroup } from './use-local-task-quiet-group'

export function useLocalTaskIndex(): {
  projects: LocalTaskProject[]
  tasks: LocalTask[]
  index: LocalTaskIndex
} {
  const projects = useLocalTasksDomain((state) => state.projects)
  const tasks = useLocalTasksDomain((state) => state.tasks)
  const index = useMemo(() => buildLocalTaskIndex(projects, tasks), [projects, tasks])
  return { projects, tasks, index }
}

/** Everything the list, board, rail and keyboard read; derived once per store change. */
export function useLocalTaskListModel() {
  const { projects, tasks, index } = useLocalTaskIndex()
  const hostLabels = useLocalTaskEndpointLabels()
  const requestedScope = useLocalTaskPage((state) => state.scopeProjectId)
  const view = useLocalTaskPage((state) => state.view)
  const filters = useLocalTaskPage((state) => state.filters)
  const query = useLocalTaskPage((state) => state.query)
  const layout = useLocalTaskPage((state) => state.layout)
  const showCanceled = useLocalTaskPage((state) => state.showCanceledColumn)
  const groupBy = useLocalTaskPage((state) => state.groupBy)
  const sortBy = useLocalTaskPage((state) => state.sortBy)
  const collapsedGroupKeys = useLocalTaskPage((state) => state.collapsedGroupKeys)
  const collapsedTaskIds = useLocalTaskPage((state) => state.collapsedTaskIds)
  const foldedTaskIds = useMemo(() => new Set(collapsedTaskIds), [collapsedTaskIds])
  // Why: a project removed elsewhere falls back to all projects instead of an empty page.
  const scopeProjectId =
    requestedScope && index.projectsById.has(requestedScope) ? requestedScope : null
  const scopeTasks = useMemo(() => tasksInScope(tasks, scopeProjectId), [tasks, scopeProjectId])
  const counts = useMemo(() => countLocalTaskViews(scopeTasks, index), [scopeTasks, index])
  const taskCountByProject = useMemo(() => {
    const counts = new Map<string, number>()
    for (const task of tasks) {
      counts.set(task.projectId, (counts.get(task.projectId) ?? 0) + 1)
    }
    return counts
  }, [tasks])
  const progress = useLocalTasksDomain((state) => state.progress)
  const needsYouDrafts = useLocalTaskNeedsYou((state) => state.drafts)
  const needsYouTaskIds = useMemo(
    () =>
      new Set(
        buildLocalTaskNeedsYouRows({
          progress,
          drafts: needsYouDrafts,
          tasksById: index.tasksById,
          scopeProjectId
        }).map((row) => row.task.id)
      ),
    [progress, needsYouDrafts, index, scopeProjectId]
  )
  const needsYouProgress = filters.needsYou ? progress : null
  const visibility = useMemo(
    () => ({
      // The Needs you view draws its own rows; the list behind it keeps the full set.
      view: view === 'needs-you' || view === 'dispatcher' || view === 'drafts' ? 'all' : view,
      filters,
      query,
      ...(filters.needsYou ? { onlyTaskIds: localTaskIdsNeedingYou(needsYouProgress) } : {})
    }),
    [view, filters, query, needsYouProgress]
  )
  const grouping = useMemo(() => ({ groupBy, sortBy }), [groupBy, sortBy])
  const allGroups = useMemo(
    () =>
      layout === 'list'
        ? groupLocalTasksForList(scopeTasks, index, scopeProjectId, visibility, grouping)
        : [],
    [layout, scopeTasks, index, scopeProjectId, visibility, grouping]
  )
  const columns = useMemo(
    () =>
      layout === 'board'
        ? orderLocalTaskBoardColumns(
            buildLocalTaskBoardColumns(scopeTasks, index, scopeProjectId, visibility, {
              sortBy,
              showCanceled
            })
          )
        : [],
    [layout, scopeTasks, index, scopeProjectId, visibility, sortBy, showCanceled]
  )
  const shownTaskIds = useMemo(
    () =>
      new Set(
        layout === 'list'
          ? flattenLocalTaskGroups(allGroups)
          : columns.flatMap((column) => column.tasks.map((task) => task.id))
      ),
    [layout, allGroups, columns]
  )
  // Why only the All view: a status view already says what it holds; the band would repeat it.
  const band = useMemo(
    () =>
      view === 'all'
        ? buildLocalTaskNeedsYouBand({ progress, index, visibleIds: shownTaskIds })
        : EMPTY_LOCAL_TASK_BAND,
    [view, progress, index, shownTaskIds]
  )
  const { groups, quiet } = useLocalTaskQuietGroup({
    groups: allGroups,
    enabled: layout === 'list',
    scopeTasks,
    index,
    scopeProjectId,
    visibility,
    options: grouping,
    shownTaskIds,
    bandIds: band.ids
  })
  const listGroups = useMemo(() => (quiet ? [...groups, quiet] : groups), [groups, quiet])
  const bandTaskIds = useMemo(
    () => [...band.waiting, ...band.review].map((row) => row.task.id),
    [band]
  )
  // Every list row with nothing folded or collapsed; what a hidden cursor falls back along.
  const listTaskIds = useMemo(
    () => [...bandTaskIds, ...flattenLocalTaskGroups(listGroups).filter((id) => !band.ids.has(id))],
    [band, bandTaskIds, listGroups]
  )
  const orderedTaskIds = useMemo(
    () =>
      layout === 'list'
        ? [
            ...bandTaskIds,
            ...flattenLocalTaskGroups(
              [
                ...groups.filter((group) => !isLocalTaskGroupCollapsed(group, collapsedGroupKeys)),
                ...(quiet && !isLocalTaskQuietGroupCollapsed(collapsedGroupKeys) ? [quiet] : [])
              ],
              foldedTaskIds
            ).filter((id) => !band.ids.has(id))
          ]
        : columns.flatMap((column) => column.tasks.map((task) => task.id)),
    [layout, groups, quiet, columns, collapsedGroupKeys, foldedTaskIds, band, bandTaskIds]
  )
  return {
    projects,
    tasks,
    index,
    scopeProjectId,
    scopeProject: scopeProjectId ? index.projectsById.get(scopeProjectId) : undefined,
    scopeTasks,
    counts,
    taskCountByProject,
    groups,
    quiet,
    columns,
    shownTaskIds,
    needsYouTaskIds,
    orderedTaskIds,
    listTaskIds,
    foldedTaskIds,
    layout,
    hostLabels,
    band
  }
}

export type LocalTaskListModel = ReturnType<typeof useLocalTaskListModel>
