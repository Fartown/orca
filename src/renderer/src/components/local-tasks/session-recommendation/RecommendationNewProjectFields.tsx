import type { Dispatch } from 'react'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { LOCAL_TASK_PROJECT_NAME_MAX } from '../../../../../shared/local-tasks/local-task-model'
import type { NewTaskDraft } from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { RecommendationCardAction } from './recommendation-draft-state'

/** The project a draft would create with its task: its name and prefix, editable before confirm. */
export function RecommendationNewProjectFields({
  newProject,
  dispatch
}: {
  newProject: NonNullable<NewTaskDraft['newProject']>
  dispatch: Dispatch<RecommendationCardAction>
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="my-1 flex items-center gap-2 text-foreground">
      <Input
        value={newProject.name}
        maxLength={LOCAL_TASK_PROJECT_NAME_MAX}
        onChange={(event) => dispatch({ type: 'newProject', name: event.target.value })}
        aria-label={t('localTasks.recommend.newProjectName', 'Project name')}
        placeholder={t('localTasks.recommend.newProjectName', 'Project name')}
        className="h-7 min-w-0 flex-1"
      />
      <Input
        value={newProject.prefix}
        maxLength={10}
        onChange={(event) =>
          dispatch({ type: 'newProject', prefix: event.target.value.toUpperCase() })
        }
        aria-label={t('localTasks.recommend.newProjectPrefix', 'Prefix')}
        placeholder={t('localTasks.recommend.newProjectPrefix', 'Prefix')}
        variant="code"
        className="h-7 w-20 shrink-0"
      />
    </div>
  )
}
