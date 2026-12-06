import { useMemo, useState, type Dispatch, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, FolderPlus, Link2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { localTaskRecommendParentCandidates } from '../../../../../shared/local-tasks/local-task-hierarchy'
import type {
  LocalTask,
  LocalTaskProject
} from '../../../../../shared/local-tasks/local-task-types'
import type { NewTaskDraft } from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import {
  collectLocalTaskLabels,
  firstStatusInCategory,
  type LocalTaskIndex
} from '@/local-tasks/local-task-grouping'
import {
  localTaskDefaultStatusNames,
  localTaskPriorityLabel
} from '@/local-tasks/local-task-vocabulary-copy'
import {
  LocalTaskLabelsPicker,
  LocalTaskParentPicker,
  LocalTaskPrioritySelect,
  LocalTaskProjectSelect,
  LocalTaskStatusSelect
} from '../LocalTaskFieldPickers'
import type { RecommendationCardAction } from './recommendation-draft-state'

type NewProject = NonNullable<NewTaskDraft['newProject']>

/** A project the draft would create, offered beside the library's existing projects. */
function NewProjectSelect({
  newProject,
  projects,
  dispatch
}: {
  newProject: NewProject
  projects: readonly LocalTaskProject[]
  dispatch: Dispatch<RecommendationCardAction>
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="xs" className="max-w-56">
          <FolderPlus className="size-3.5" />
          <span className="truncate">
            {t('localTasks.recommend.newProject', 'New project: {{name}}', {
              name: newProject.name
            })}
          </span>
          <span className="font-mono text-2xs text-muted-foreground">{newProject.prefix}</span>
          <ChevronDown className="size-3 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value=""
          onValueChange={(projectId) => dispatch({ type: 'project', projectId })}
        >
          {projects.map((project) => (
            <DropdownMenuRadioItem key={project.id} value={project.id}>
              {project.name}
              <span className="font-mono text-2xs text-muted-foreground">{project.prefix}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Status, priority and labels, folded behind a one-line summary of what they are now. */
function MoreFields({
  draft,
  project,
  labelSuggestions,
  dispatch
}: {
  draft: NewTaskDraft
  project: LocalTaskProject | undefined
  labelSuggestions: readonly string[]
  dispatch: Dispatch<RecommendationCardAction>
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  // Why this default: the host gives a task without a status its project's first unstarted one.
  const statusId =
    draft.task.statusId ??
    (firstStatusInCategory(project, 'unstarted') ?? project?.statuses[0])?.id ??
    null
  const statusName =
    project?.statuses.find((status) => status.id === statusId)?.name ??
    localTaskDefaultStatusNames().unstarted
  const priority = draft.task.priority ?? 0
  const labels = draft.task.labels ?? []
  const summary = [
    statusName,
    localTaskPriorityLabel(priority),
    labels.length > 0 ? labels.join(', ') : t('localTasks.recommend.noLabels', 'No labels')
  ].join(' · ')
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-w-0 items-center gap-1 self-start text-xs text-muted-foreground hover:text-foreground"
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0" />
        )}
        <span className="truncate">
          {open
            ? t('localTasks.recommend.more', 'More')
            : t('localTasks.recommend.moreSummary', 'More: {{summary}}', { summary })}
        </span>
      </button>
      {open ? (
        <div className="flex flex-wrap items-center gap-2 pl-4">
          <LocalTaskStatusSelect
            project={project}
            value={statusId}
            onChange={(next) => dispatch({ type: 'status', statusId: next })}
          />
          <LocalTaskPrioritySelect
            value={priority}
            onChange={(next) => dispatch({ type: 'priority', priority: next })}
          />
          <LocalTaskLabelsPicker
            value={labels}
            suggestions={labelSuggestions}
            onToggle={(label) => dispatch({ type: 'label', label })}
          />
        </div>
      ) : null}
    </div>
  )
}

/**
 * The new task a recommendation proposes: title and description edit in place; it sits in a
 * project and under a parent (clearable), or moves onto an existing task instead.
 */
export function RecommendationTaskDraftForm({
  draft,
  projects,
  tasks,
  index,
  dispatch,
  onSearch,
  reason
}: {
  draft: NewTaskDraft
  projects: readonly LocalTaskProject[]
  tasks: readonly LocalTask[]
  index: LocalTaskIndex
  dispatch: Dispatch<RecommendationCardAction>
  onSearch: () => void
  /** Why this draft; it sits above the collapsed fields, as the reading order of the card. */
  reason: ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const project = projects.find((candidate) => candidate.id === draft.projectId)
  const parents = useMemo(
    () =>
      draft.newProject
        ? []
        : localTaskRecommendParentCandidates(null, draft.projectId, tasks, index),
    [draft.newProject, draft.projectId, tasks, index]
  )
  const labelSuggestions = useMemo(() => collectLocalTaskLabels(tasks), [tasks])
  return (
    <>
      <Input
        value={draft.task.title}
        maxLength={200}
        onChange={(event) => dispatch({ type: 'title', value: event.target.value })}
        aria-label={t('localTasks.recommend.field.title', 'Title')}
      />
      <Textarea
        value={draft.task.description}
        maxLength={4000}
        onChange={(event) => dispatch({ type: 'description', value: event.target.value })}
        aria-label={t('localTasks.recommend.field.description', 'Description')}
        className="max-h-40 min-h-16"
      />
      <div className="flex flex-wrap items-center gap-2">
        {draft.newProject ? (
          <NewProjectSelect newProject={draft.newProject} projects={projects} dispatch={dispatch} />
        ) : (
          <LocalTaskProjectSelect
            projects={projects}
            value={draft.projectId}
            onChange={(projectId) => dispatch({ type: 'project', projectId })}
          />
        )}
        <LocalTaskParentPicker
          candidates={parents}
          value={draft.parentId}
          onChange={(parentId) => dispatch({ type: 'parent', parentId })}
          emptyText={t('localTasks.recommend.noParent', 'No parent task')}
          disabled={parents.length === 0 && draft.parentId === null}
        />
        <Button variant="ghost-muted" size="xs" disabled={tasks.length === 0} onClick={onSearch}>
          <Link2 />
          {t('localTasks.recommend.attachExisting', 'Link to an existing task instead…')}
        </Button>
      </div>
      {reason}
      <MoreFields
        draft={draft}
        project={project}
        labelSuggestions={labelSuggestions}
        dispatch={dispatch}
      />
    </>
  )
}
