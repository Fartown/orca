import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { LocalTask } from '../../../../../shared/local-tasks/local-task-types'

type Choice = { taskId: string } | { newTask: true }

const NEW = '__new__'

function Row({
  value,
  checked,
  hint,
  children
}: {
  value: string
  checked: boolean
  hint?: string | null
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <label
      className={cn(
        'flex min-w-0 cursor-pointer items-start gap-2 rounded px-1.5 py-1.5 text-xs hover:bg-accent',
        checked && 'bg-accent'
      )}
    >
      <RadioGroupItem value={value} className="mt-px size-3.5" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-1.5">{children}</span>
        {hint ? <span className="truncate text-2xs text-muted-foreground">{hint}</span> : null}
      </span>
    </label>
  )
}

/** Several tasks fit: up to three candidates and a new task; nothing is picked for the user. */
export function RecommendationCandidateList({
  candidates,
  newTitle,
  newParentTitle,
  choice,
  disabled,
  onChoose
}: {
  candidates: readonly LocalTask[]
  newTitle: string
  /** Where the new task would sit, so picking it is not a leap. */
  newParentTitle: string | null
  choice: Choice | null
  disabled: boolean
  onChoose: (choice: Choice) => void
}): React.JSX.Element {
  const t = useTranslate()
  const value = !choice ? '' : 'taskId' in choice ? choice.taskId : NEW
  return (
    <RadioGroup
      layout="rows"
      value={value}
      disabled={disabled}
      aria-label={t('localTasks.recommend.chooseCaption', 'Several tasks fit, pick one')}
      onValueChange={(next) => onChoose(next === NEW ? { newTask: true } : { taskId: next })}
    >
      {candidates.map((task) => (
        <Row key={task.id} value={task.id} checked={value === task.id}>
          <span className="shrink-0 font-mono text-2xs text-muted-foreground">{task.ref}</span>
          <span className="min-w-0 truncate text-foreground">{task.title}</span>
        </Row>
      ))}
      <Row
        value={NEW}
        checked={value === NEW}
        hint={
          newParentTitle
            ? t('localTasks.recommend.newTaskUnder', 'Under “{{title}}”', {
                title: newParentTitle
              })
            : null
        }
      >
        <span className="min-w-0 truncate text-foreground">
          {t('localTasks.recommend.newTaskOption', 'New task: {{title}}', {
            title: newTitle
          })}
        </span>
      </Row>
    </RadioGroup>
  )
}
