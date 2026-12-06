import { memo, useEffect, useMemo } from 'react'
import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { clampLocalTaskCursor } from '@/local-tasks/local-task-cursor'
import {
  localTaskGroupKey,
  localTaskListGroupTasks,
  tallyLocalTaskGroups,
  unfoldedLocalTaskLines,
  type LocalTaskGroupTally,
  type LocalTaskListEntry,
  type LocalTaskListGroup
} from '@/local-tasks/local-task-list-groups'
import { localTaskPageStore, useLocalTaskPage } from '@/local-tasks/local-task-page-store'
import { useLocalTasksDomain } from '@/local-tasks/local-tasks-domain-store'
import {
  LocalTaskGroupIcon,
  canCreateInGroup,
  localTaskGroupLabel,
  openCreateInGroup
} from './LocalTaskGroupHead'
import { LocalTaskRow, localTaskStatusHeading } from './LocalTaskRow'
import { LocalTaskNeedsYouBand } from './LocalTaskNeedsYouBand'
import { LocalTaskEmptyView } from './LocalTaskEmptyView'
import {
  isLocalTaskGroupCollapsed,
  isLocalTaskQuietGroupCollapsed
} from '@/local-tasks/local-task-group-collapse'
import type { LocalTaskListModel } from './use-local-task-list-model'
import { LocalTaskQuietGroupHeader } from './LocalTaskQuietGroupHeader'

function GroupHeader({
  group,
  collapsed,
  onToggle,
  model,
  tally
}: {
  group: LocalTaskListGroup
  collapsed: boolean
  onToggle: () => void
  model: LocalTaskListModel
  tally: LocalTaskGroupTally
}): React.JSX.Element {
  const t = useTranslate()
  const { shown, inBand } = tally
  const writable = useLocalTasksDomain((state) => canCreateInGroup(state, group, model))
  return (
    <div className="flex h-8 items-center gap-2 border-b border-border/40 bg-muted/30 pr-2 pl-2">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium text-foreground"
      >
        {collapsed ? (
          <ChevronRight className="size-3.5 text-muted-foreground" />
        ) : (
          <ChevronDown className="size-3.5 text-muted-foreground" />
        )}
        <LocalTaskGroupIcon head={group} />
        <span className="truncate">{localTaskGroupLabel(group)}</span>
        <span className="text-2xs tabular-nums text-muted-foreground">{shown}</span>
        {inBand > 0 ? (
          <span className="truncate text-2xs font-normal text-muted-foreground">
            {t('localTasks.list.moreInNeedsYou', 'View {{count}} more through Needs you tasks', {
              count: inBand
            })}
          </span>
        ) : null}
      </button>
      {writable ? (
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => openCreateInGroup(group, model)}
          aria-label={t('localTasks.list.addInGroup', 'New task in {{group}}', {
            group: localTaskGroupLabel(group)
          })}
        >
          <Plus className="size-3.5" />
        </Button>
      ) : null}
    </div>
  )
}

function GroupEntries({
  entries,
  model,
  statusHeading
}: {
  entries: readonly LocalTaskListEntry[]
  model: LocalTaskListModel
  statusHeading: ReturnType<typeof localTaskStatusHeading> | null
}): React.JSX.Element {
  const folded = model.foldedTaskIds
  const banded = model.band.ids
  return (
    <>
      {entries.map((entry) => (
        <div key={entry.task.id}>
          <LocalTaskRow
            task={entry.task}
            index={model.index}
            statusHeading={statusHeading}
            depth={0}
            folded={entry.children.length > 0 ? folded.has(entry.task.id) : null}
            hostLabels={model.hostLabels}
          />
          {unfoldedLocalTaskLines(entry.lines, folded)
            .filter((line) => !banded.has(line.task.id))
            .map((line) => (
              <LocalTaskRow
                key={line.task.id}
                task={line.task}
                index={model.index}
                statusHeading={statusHeading}
                depth={line.depth}
                folded={line.childCount > 0 ? folded.has(line.task.id) : null}
                hostLabels={model.hostLabels}
              />
            ))}
        </div>
      ))}
    </>
  )
}

/**
 * Grouped as the toolbar says; subtasks of any depth sit indented under a shown parent, and each
 * level folds on its own (REQ-004, REQ-006).
 */
export const LocalTaskList = memo(function LocalTaskList({
  model
}: {
  model: LocalTaskListModel
}): React.JSX.Element {
  const t = useTranslate()
  useUiLanguageRevision()
  const collapsed = useLocalTaskPage((state) => state.collapsedGroupKeys)
  const previewOpen = useLocalTaskPage((state) => state.previewOpen)
  const banded = model.band.ids
  const quietCollapsed = isLocalTaskQuietGroupCollapsed(collapsed)
  const tallies = useMemo(
    () =>
      tallyLocalTaskGroups(
        model.groups,
        localTaskListGroupTasks(model.groups),
        (group, task) => localTaskGroupKey(task, model.index, group.kind) === group.key,
        banded
      ),
    [banded, model.groups, model.index]
  )
  useEffect(() => {
    if (previewOpen) {
      return
    }
    const page = localTaskPageStore.getState()
    const cursor = clampLocalTaskCursor(page.cursorTaskId, model.listTaskIds, model.orderedTaskIds)
    if (cursor !== page.cursorTaskId) {
      page.setCursor(cursor)
    }
  }, [model.listTaskIds, model.orderedTaskIds, previewOpen])
  if (model.groups.length === 0 && !model.quiet && banded.size === 0) {
    return (
      <LocalTaskEmptyView
        hasTasks={model.scopeTasks.length > 0}
        scopeProjectId={model.scopeProjectId}
      />
    )
  }
  return (
    <div className="@container/local-task-list min-h-0 flex-1 overflow-y-auto rounded-md border border-border/60 scrollbar-sleek">
      <LocalTaskNeedsYouBand model={model} />
      {model.groups.map((group, at) => {
        const entries = group.entries.filter((entry) => !banded.has(entry.task.id))
        const tally = tallies[at] ?? { shown: 0, inBand: 0 }
        if (tally.shown + tally.inBand === 0) {
          return null
        }
        const isCollapsed = isLocalTaskGroupCollapsed(group, collapsed)
        const label = localTaskGroupLabel(group)
        const statusHeading =
          group.kind === 'status' || group.kind === 'category'
            ? localTaskStatusHeading(group)
            : null
        return (
          <section key={group.key} aria-label={label}>
            <GroupHeader
              group={group}
              collapsed={isCollapsed}
              model={model}
              tally={tally}
              onToggle={() => localTaskPageStore.getState().toggleGroupCollapsed(group.key)}
            />
            {isCollapsed ? null : (
              <GroupEntries entries={entries} model={model} statusHeading={statusHeading} />
            )}
          </section>
        )
      })}
      {model.quiet ? (
        <section aria-label={t('localTasks.list.quiet', 'Quiet lately')}>
          <LocalTaskQuietGroupHeader
            count={model.quiet.count}
            collapsed={quietCollapsed}
            onToggle={() => localTaskPageStore.getState().toggleGroupCollapsed('quiet')}
          />
          {quietCollapsed ? null : (
            <GroupEntries entries={model.quiet.entries} model={model} statusHeading={null} />
          )}
        </section>
      ) : null}
    </div>
  )
})
