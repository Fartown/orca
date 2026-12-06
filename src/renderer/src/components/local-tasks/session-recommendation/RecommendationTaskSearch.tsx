import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { translate } from '@/i18n/i18n'
import type {
  LocalTask,
  LocalTaskProject
} from '../../../../../shared/local-tasks/local-task-types'
import { LocalTaskStatusIcon } from '../LocalTaskIcons'

/** Links the session to an existing task of the same library instead of creating one. */
export function RecommendationTaskSearch({
  projects,
  tasks,
  onPick,
  onBack
}: {
  projects: readonly LocalTaskProject[]
  /** The library's tasks, the draft's project first. */
  tasks: readonly LocalTask[]
  onPick: (taskId: string) => void
  onBack: () => void
}): React.JSX.Element {
  const statusOf = (task: LocalTask) =>
    projects
      .find((project) => project.id === task.projectId)
      ?.statuses.find((status) => status.id === task.statusId)
  return (
    <div className="flex flex-col gap-2">
      <Button size="xs" variant="ghost-muted" className="self-start" onClick={onBack}>
        <ArrowLeft />
        {translate('localTasks.recommend.backToSuggestion', 'Back to the suggestion')}
      </Button>
      <Command surface="inline" density="menu">
        <CommandInput
          autoFocus
          placeholder={translate('localTasks.recommend.searchPlaceholder', 'Find a task to link')}
        />
        <CommandList className="max-h-64">
          <CommandEmpty>
            {translate('localTasks.recommend.searchEmpty', 'No matching task.')}
          </CommandEmpty>
          <CommandGroup>
            {tasks.map((task) => {
              const status = statusOf(task)
              return (
                <CommandItem
                  key={task.id}
                  value={`${task.ref} ${task.title}`}
                  onSelect={() => onPick(task.id)}
                >
                  {status ? (
                    <LocalTaskStatusIcon
                      category={status.category}
                      color={status.color}
                      className="size-3"
                    />
                  ) : null}
                  <span className="shrink-0 whitespace-nowrap font-mono text-2xs text-muted-foreground">
                    {task.ref}
                  </span>
                  <span className="min-w-0 truncate">{task.title}</span>
                </CommandItem>
              )
            })}
          </CommandGroup>
        </CommandList>
      </Command>
    </div>
  )
}
