import type { TaskPageComposerActionsModel } from './use-task-page-composer-actions'
import { TaskPageListChrome } from './ListChrome'
import { TaskPageContent } from './Content'

import { TaskPageSourceBar } from './SourceBar'
import { LocalTaskPage } from '@/components/local-tasks/LocalTaskPage'
import { useLocalTaskSourceActive } from '@/components/local-tasks/LocalTaskSource'

import { RailPage, RailPageBody } from '@/components/rail-page/RailPage'
export function TaskPageFrame({
  model
}: {
  model: TaskPageComposerActionsModel
}): React.JSX.Element | null {
  const localActive = useLocalTaskSourceActive()
  return (
    <RailPage>
      {localActive ? <LocalTaskPage sourceBar={<TaskPageSourceBar model={model} />} /> : null}
      {localActive ? null : (
        <>
          <TaskPageListChrome model={model} />
          <RailPageBody>
            <TaskPageContent model={model} />
          </RailPageBody>
        </>
      )}
    </RailPage>
  )
}
